import assert from "node:assert/strict";
import test from "node:test";
import { Event, ProxyChannel, type IChannel } from "@tcode/rpc";
import type { ISettingService } from "@tcode/services";
import type { AppSettings } from "@tcode/shared";
import { wrapSettingServiceWithNetworkPolicySync } from "./settingNetworkSync.js";

test("renderer settingService.update 包装仅在网络/证书字段落盘后同步通知 main", async () => {
  const synced: Partial<AppSettings>[] = [];
  let updateCalls = 0;
  const wrapped = wrapSettingServiceWithNetworkPolicySync(
    {
      async update(patch: Partial<AppSettings>) {
        updateCalls += 1;
        if (patch.httpProxy === "fail") {
          throw new Error("persist failed");
        }
      },
    } as never,
    {
      syncAppSettings: (patch: Partial<AppSettings>) => {
        synced.push(patch);
      },
    },
  );

  await wrapped.update({ closeToTrayOnWindows: true });
  assert.equal(synced.length, 0);

  await assert.rejects(() => wrapped.update({ httpProxy: "fail" }), /persist failed/);
  assert.equal(synced.length, 0);

  await wrapped.update({ httpProxy: "", embeddedBrowserAllowInsecureCertificates: true });
  assert.equal(updateCalls, 3);
  assert.deepEqual(synced, [{ httpProxy: "", embeddedBrowserAllowInsecureCertificates: true }]);
});

test("使用 ProxyChannel.toService 包装后保留 get 等全部代理方法并拦截 update 同步", async () => {
  const rpcCalls: Array<{ command: string; arg: unknown }> = [];
  const synced: Partial<AppSettings>[] = [];
  const channel: IChannel = {
    async call<T>(command: string, arg?: unknown): Promise<T> {
      rpcCalls.push({ command, arg });
      if (command === "get") {
        return { httpProxy: "http://127.0.0.1:7890" } as T;
      }
      if (command === "getUserInstructions") {
        return "custom-instructions" as T;
      }
      return undefined as T;
    },
    listen<T>(): Event<T> {
      return Event.None as Event<T>;
    },
  };

  const remoteProxy = ProxyChannel.toService<ISettingService>(channel);
  const wrapped = wrapSettingServiceWithNetworkPolicySync(remoteProxy, {
    syncAppSettings: (patch: Partial<AppSettings>) => {
      synced.push(patch);
    },
  });

  const currentSettings = await wrapped.get();
  assert.equal(currentSettings.httpProxy, "http://127.0.0.1:7890");
  assert.equal(await wrapped.getUserInstructions(), "custom-instructions");
  assert.equal((wrapped as unknown as { then?: unknown }).then, undefined);

  await wrapped.update({ httpProxy: "http://127.0.0.1:8888" });
  assert.deepEqual(rpcCalls, [
    { command: "get", arg: [] },
    { command: "getUserInstructions", arg: [] },
    { command: "update", arg: [{ httpProxy: "http://127.0.0.1:8888" }] },
  ]);
  assert.deepEqual(synced, [{ httpProxy: "http://127.0.0.1:8888" }]);
});
