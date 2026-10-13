import assert from "node:assert/strict";
import { test } from "node:test";
import { createPluginManagementService } from "./pluginManagementService.js";

test("包事务失败也恢复宿主 admission，后续事务按顺序执行", async () => {
  const events: string[] = [];
  let finish: (() => void) | undefined;
  const blocked = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const service = createPluginManagementService({
    beforeRuntimeChanged: async () => {
      events.push("暂停");
    },
    onRuntimeChanged: async () => {
      events.push("恢复");
    },
    tcodeAgentService: {
      uninstallPlugin: async () => {
        events.push("卸载");
        await blocked;
        throw new Error("锁文件");
      },
      updatePlugin: async () => {
        events.push("更新");
        return {};
      },
    } as never,
  });
  const params = { workspacePath: "C:/fixture", pluginId: "computer-use@tcode-hub" };
  const first = service.uninstallPlugin(params);
  const rejected = assert.rejects(first, /锁文件/);
  const second = service.updatePlugin(params);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, ["暂停", "卸载"]);
  finish!();
  await rejected;
  await second;
  assert.deepEqual(events, ["暂停", "卸载", "恢复", "暂停", "更新", "恢复"]);
});
