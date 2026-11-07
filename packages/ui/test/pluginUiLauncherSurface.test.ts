import assert from "node:assert/strict";
import test from "node:test";
import type { PluginUiSurfaceEntry } from "@tcode/services";
import { resolveLauncherSurface } from "../src/plugin-ui/domain/launcherSurface.js";

const surface = {
  id: "viewer",
  pluginId: "office",
  server: "office",
  resourceUri: "ui://office/viewer",
  title: "文档查看器",
} as unknown as PluginUiSurfaceEntry;

test("菜单入口直接使用已加载的面板清单，不再异步重读", async () => {
  let resolveCalls = 0;
  const resolved = await resolveLauncherSurface({
    variant: "menu",
    surface,
    resolve: async () => {
      resolveCalls += 1;
      // 模拟菜单卸载后重读结果被丢弃的现象：旧实现因此静默返回。
      return undefined;
    },
  });
  assert.equal(resolved, surface);
  assert.equal(resolveCalls, 0);
});

test("菜单入口的清单里没有该面板时返回不可用，而不是静默", async () => {
  const resolved = await resolveLauncherSurface({
    variant: "menu",
    surface: undefined,
    resolve: async () => surface,
  });
  assert.equal(resolved, null);
});

test("空白页入口继续向桥重读最新清单，并保留已不是当前目标的静默语义", async () => {
  assert.equal(
    await resolveLauncherSurface({
      variant: "launcher",
      surface: undefined,
      resolve: async () => surface,
    }),
    surface,
  );
  assert.equal(
    await resolveLauncherSurface({ variant: "launcher", surface, resolve: async () => null }),
    null,
  );
  assert.equal(
    await resolveLauncherSurface({ variant: "launcher", surface, resolve: async () => undefined }),
    undefined,
  );
});
