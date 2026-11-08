import assert from "node:assert/strict";
import { after, test } from "node:test";
import { resolveEffectiveComputerUseRuntime } from "./computerUsePluginRuntime.js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// 测试夹具属于 Hub 测试工程；动态加载避免将它编入 services 的生产 rootDir。
const { prepareComputerUseFixture, removeComputerUseFixtures } = (await import(
  pathToFileURL(resolve(import.meta.dirname, "../../../../apps/tcode-hub/test/zipFixtures.ts")).href
)) as {
  prepareComputerUseFixture(): Promise<{ root: string; version: string }>;
  removeComputerUseFixtures(): Promise<void>;
};

const fixture = await prepareComputerUseFixture();

// 夹具是固定分发包的完整解包副本，测试结束时清理。
after(removeComputerUseFixtures);

const context = { workspacePath: process.cwd(), workspaceIdentity: "local-workspace" };
const options = {
  context,
  platform: "win32" as const,
  arch: "x64" as const,
  electronVersion: "41.0.3",
  clientVersion: "0.0.11",
};
const basePlugin = {
  id: "computer-use@tcode-hub",
  name: "computer-use",
  enabled: true,
  marketplace: "tcode-hub",
  source: "marketplace",
  version: fixture.version,
  rootPath: fixture.root,
  skillRootCount: 1,
  commandRootCount: 0,
  mcpServerNames: [],
};

test("读取 CLI 的有效作用域状态及安装目录，不承认个人来源同名插件", async () => {
  let requested;
  const descriptor = await resolveEffectiveComputerUseRuntime({
    ...options,
    pluginService: {
      listPlugins: async (params) => {
        requested = params;
        return { plugins: [basePlugin], diagnostics: [] };
      },
    },
  });
  assert.deepEqual(requested, context);
  assert.equal(descriptor?.pluginRoot, basePlugin.rootPath);
  assert.equal(
    await resolveEffectiveComputerUseRuntime({
      ...options,
      pluginService: {
        listPlugins: async () => ({
          plugins: [{ ...basePlugin, id: "computer-use@personal" }],
          diagnostics: [],
        }),
      },
    }),
    undefined,
  );
});

test("安装后默认关闭、缺失包和远程环境不装配本机 helper", async () => {
  for (const plugin of [
    { ...basePlugin, enabled: false },
    { ...basePlugin, packageStatus: "missing" as const },
  ]) {
    assert.equal(
      await resolveEffectiveComputerUseRuntime({
        ...options,
        pluginService: { listPlugins: async () => ({ plugins: [plugin], diagnostics: [] }) },
      }),
      undefined,
    );
  }
  assert.equal(
    await resolveEffectiveComputerUseRuntime({
      ...options,
      context: { ...context, remoteSessionId: "remote" },
      pluginService: { listPlugins: async () => assert.fail("远程请求不得读取本机插件") },
    }),
    undefined,
  );
});

test("插件登记版本与完整包不一致时拒绝装配", async () => {
  await assert.rejects(
    resolveEffectiveComputerUseRuntime({
      ...options,
      pluginService: {
        listPlugins: async () => ({
          plugins: [{ ...basePlugin, version: "999.0.0" }],
          diagnostics: [],
        }),
      },
    }),
    /登记版本/,
  );
});
