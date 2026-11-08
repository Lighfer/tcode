// 回归：Host 的默认产品解析链（resolveEffectiveComputerUseRuntime）不显式传入 clientVersion 时，
// 必须从受控 TCODE_APP_VERSION 取客户端版本。真实升级到 0.6.6（最低客户端 0.0.18）后，
// 旧实现回落到 0.0.11 常量，helper 不会启动；既有契约测试都显式传了 clientVersion，没有覆盖这条默认链。
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { resolveEffectiveComputerUseRuntime } from "./computerUsePluginRuntime.js";

interface Fixture {
  root: string;
  version: string;
}

const { prepareComputerUseFixture, removeComputerUseFixtures } = (await import(
  pathToFileURL(resolve(import.meta.dirname, "../../../../apps/tcode-hub/test/zipFixtures.ts")).href
)) as {
  prepareComputerUseFixture(nextRevision?: boolean): Promise<Fixture>;
  removeComputerUseFixtures(): Promise<void>;
};

// 0.6.5 = 固定旧分发基线；0.6.6 = 真实新分发包（最低客户端 0.0.18、Electron 44.7.0）。
const legacy = await prepareComputerUseFixture(false);
const current = await prepareComputerUseFixture(true);

// 两份夹具都是固定分发包的完整解包副本，测试结束时清理。
after(removeComputerUseFixtures);

const context = { workspacePath: process.cwd(), workspaceIdentity: "local-workspace" };
const common = {
  context,
  platform: "win32" as const,
  arch: "x64" as const,
  electronVersion: "44.7.0",
};
const registered = (fixture: Fixture) => ({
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
});
const serviceOf = (fixture: Fixture) => ({
  listPlugins: async () => ({ plugins: [registered(fixture)], diagnostics: [] }),
});

test("前置：夹具确实是 0.6.5 与 0.6.6 两个版本", () => {
  assert.equal(legacy.version, "0.6.5");
  assert.equal(current.version, "0.6.6");
});

test("0.6.6：宿主环境 TCODE_APP_VERSION=0.0.18 且未显式传入时，默认链返回有效运行时", async () => {
  const descriptor = await resolveEffectiveComputerUseRuntime({
    ...common,
    pluginService: serviceOf(current),
    env: { TCODE_APP_VERSION: "0.0.18" },
  });
  assert.equal(descriptor?.pluginVersion, "0.6.6");
  assert.equal(descriptor?.minimumClientVersion, "0.0.18");
});

test("0.6.6：不传 env 时读取进程环境（node.ts 的真实调用方式）", async () => {
  const previous = process.env.TCODE_APP_VERSION;
  process.env.TCODE_APP_VERSION = "0.0.18";
  try {
    const descriptor = await resolveEffectiveComputerUseRuntime({
      ...common,
      pluginService: serviceOf(current),
    });
    assert.equal(descriptor?.pluginVersion, "0.6.6");
  } finally {
    if (previous === undefined) delete process.env.TCODE_APP_VERSION;
    else process.env.TCODE_APP_VERSION = previous;
  }
});

test("0.6.6：客户端版本低于 0.0.18 或事实缺失时明确拒绝", async () => {
  for (const env of [{ TCODE_APP_VERSION: "0.0.17" }, {}] as const) {
    await assert.rejects(
      resolveEffectiveComputerUseRuntime({
        ...common,
        pluginService: serviceOf(current),
        env,
      }),
      /客户端版本/,
    );
  }
});

test("显式 clientVersion 优先于环境值", async () => {
  const descriptor = await resolveEffectiveComputerUseRuntime({
    ...common,
    pluginService: serviceOf(current),
    clientVersion: "0.0.18",
    env: { TCODE_APP_VERSION: "0.0.1" },
  });
  assert.equal(descriptor?.pluginVersion, "0.6.6");
  await assert.rejects(
    resolveEffectiveComputerUseRuntime({
      ...common,
      pluginService: serviceOf(current),
      clientVersion: "0.0.17",
      env: { TCODE_APP_VERSION: "0.0.18" },
    }),
    /客户端版本/,
  );
});

test("0.6.5 不受影响：版本事实缺失或较新时都可用", async () => {
  for (const env of [{}, { TCODE_APP_VERSION: "0.0.18" }] as const) {
    const descriptor = await resolveEffectiveComputerUseRuntime({
      ...common,
      pluginService: serviceOf(legacy),
      env,
    });
    assert.equal(descriptor?.pluginVersion, "0.6.5");
  }
});
