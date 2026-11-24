import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { AppSettings } from "@tcode/shared";
import {
  createImmediateNetworkPolicyRefresher,
  hasNetworkPolicySettingsPatch,
  parseImmediateAppSettingsSyncPayload,
} from "./desktopImmediateSettingsSync.js";

test("parseImmediateAppSettingsSyncPayload 支持非空网络项、空串清空哨兵与证书开关，并拒绝非法类型", () => {
  const updated = parseImmediateAppSettingsSyncPayload({
    httpProxy: "http://127.0.0.1:7890",
    httpProxyNoProxy: "localhost,127.0.0.1",
    httpProxyCaCertPath: "C:\\certs\\root.pem",
    embeddedBrowserAllowInsecureCertificates: true,
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.data.httpProxy, "http://127.0.0.1:7890");
    assert.equal(updated.data.httpProxyNoProxy, "localhost,127.0.0.1");
    assert.equal(updated.data.httpProxyCaCertPath, "C:\\certs\\root.pem");
    assert.equal(updated.data.embeddedBrowserAllowInsecureCertificates, true);
  }

  const cleared = parseImmediateAppSettingsSyncPayload({
    httpProxy: "",
    httpProxyNoProxy: "   ",
    httpProxyCaCertPath: "",
  });
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(Object.hasOwn(cleared.data, "httpProxy"), true);
    assert.equal(cleared.data.httpProxy, undefined);
    assert.equal(Object.hasOwn(cleared.data, "httpProxyNoProxy"), true);
    assert.equal(cleared.data.httpProxyNoProxy, undefined);
    assert.equal(Object.hasOwn(cleared.data, "httpProxyCaCertPath"), true);
    assert.equal(cleared.data.httpProxyCaCertPath, undefined);
    assert.equal(hasNetworkPolicySettingsPatch(cleared.data), true);
  }

  assert.equal(parseImmediateAppSettingsSyncPayload(null).ok, false);
  assert.equal(parseImmediateAppSettingsSyncPayload([]).ok, false);
  assert.equal(parseImmediateAppSettingsSyncPayload({ httpProxy: 123 }).ok, false);
  assert.equal(
    parseImmediateAppSettingsSyncPayload({ embeddedBrowserAllowInsecureCertificates: "yes" }).ok,
    false,
  );
});

test("4 个网络/证书字段任一变更或置空均重新读取完整设置并刷新策略，同时注明扩展进程差异", async () => {
  for (const patch of [
    { httpProxy: "http://127.0.0.1:7890" },
    { httpProxy: undefined },
    { httpProxyNoProxy: "localhost,.corp" },
    { httpProxyCaCertPath: "/tmp/ca.pem" },
    { embeddedBrowserAllowInsecureCertificates: true },
  ] satisfies Partial<AppSettings>[]) {
    const applied: Partial<AppSettings>[] = [];
    const infos: string[] = [];
    const warnings: unknown[] = [];
    const stored: Partial<AppSettings> = {
      httpProxy: "http://127.0.0.1:8888",
      httpProxyNoProxy: "localhost",
      httpProxyCaCertPath: "/etc/ssl/custom.pem",
      embeddedBrowserAllowInsecureCertificates: false,
      ...patch,
    };

    const refresher = createImmediateNetworkPolicyRefresher({
      readSettings: async () => stored,
      applyPolicies: async (settings) => {
        applied.push(settings);
      },
      logger: {
        info: (...args) => infos.push(args.map(String).join(" ")),
        warn: (...args) => warnings.push(args),
      },
    });

    const triggered = await refresher.scheduleRefresh(patch);
    assert.equal(triggered, true);
    assert.deepEqual(applied, [stored]);
    assert.equal(warnings.length, 0);
    assert.equal(infos.length, 1);
    assert.match(infos[0]!, /extension host.*restart/i);
  }
});

test("非网络/证书设置变更不触发 Chromium 网络策略刷新", async () => {
  let reads = 0;
  let applies = 0;
  const refresher = createImmediateNetworkPolicyRefresher({
    readSettings: async () => {
      reads += 1;
      return {};
    },
    applyPolicies: async () => {
      applies += 1;
    },
    logger: { info: () => {}, warn: () => {} },
  });

  const triggered = await refresher.scheduleRefresh({
    closeToTrayOnWindows: false,
    keepAwakeWhileRunning: true,
    receivePreviewUpdates: true,
  });

  assert.equal(triggered, false);
  assert.equal(reads, 0);
  assert.equal(applies, 0);
});

test("连续变更按串行排队并在执行前重读最新完整设置，读取失败记录 warn 不抛出", async () => {
  let latestProxy: string | undefined = "http://127.0.0.1:7890";
  let releaseFirst!: () => void;
  let markFirstApplied!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const firstApplied = new Promise<void>((resolve) => {
    markFirstApplied = resolve;
  });
  const appliedOrder: Array<string | undefined> = [];
  const warnings: unknown[] = [];

  const refresher = createImmediateNetworkPolicyRefresher({
    readSettings: async () => ({ httpProxy: latestProxy }),
    applyPolicies: async (settings) => {
      appliedOrder.push(settings.httpProxy);
      if (appliedOrder.length === 1) {
        markFirstApplied();
        await firstGate;
      }
    },
    logger: {
      info: () => {},
      warn: (...args) => warnings.push(args),
    },
  });

  const first = refresher.scheduleRefresh({ httpProxy: "http://127.0.0.1:7890" });
  await firstApplied;
  latestProxy = undefined;
  const second = refresher.scheduleRefresh({ httpProxy: undefined });
  releaseFirst();
  await Promise.all([first, second]);

  assert.deepEqual(appliedOrder, ["http://127.0.0.1:7890", undefined]);
  assert.equal(warnings.length, 0);

  const failingRefresher = createImmediateNetworkPolicyRefresher({
    readSettings: async () => {
      throw new Error("disk error");
    },
    applyPolicies: async () => {},
    logger: {
      info: () => {},
      warn: (...args) => warnings.push(args),
    },
  });
  await failingRefresher.scheduleRefresh({ httpProxyCaCertPath: "/tmp/ca.pem" });
  assert.equal(warnings.length, 1);
});

test("主进程 syncImmediateAppSettings 接入网络策略热更新调度器", async () => {
  const source = await readFile(new URL("./index.ts", import.meta.url), "utf8");
  assert.match(source, /createImmediateNetworkPolicyRefresher\(/);
  assert.match(source, /void networkPolicyRefresher\.scheduleRefresh\(patch\);/);
});
