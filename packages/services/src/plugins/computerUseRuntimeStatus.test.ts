// Computer Use 运行时状态投影：设置页经 Host 读取的 inactive / ready / unavailable。
// 约定见 cua-permission-broker/computer-use.spec.md「运行时状态与失败原因」；
// 这里用真实分发包（0.6.5 / 0.6.6）夹具固定每个原因码，以及「装配与状态查询结论一致」。
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { buildRemoteWorkspaceIdentity } from "@tcode/shared";
import {
  evaluateEffectiveComputerUseRuntime,
  resolveEffectiveComputerUseRuntime,
  toComputerUseRuntimeStatus,
} from "./computerUsePluginRuntime.js";

interface Fixture {
  root: string;
  version: string;
}

// 测试夹具属于 Hub 测试工程；动态加载避免将它编入 services 的生产 rootDir。
const { prepareComputerUseFixture, removeComputerUseFixtures } = (await import(
  pathToFileURL(resolve(import.meta.dirname, "../../../../apps/tcode-hub/test/zipFixtures.ts")).href
)) as {
  prepareComputerUseFixture(nextRevision?: boolean): Promise<Fixture>;
  removeComputerUseFixtures(): Promise<void>;
};

// 0.6.6 = 真实新分发包（最低客户端 0.0.18、Electron 44.7.0）。
const current = await prepareComputerUseFixture(true);

// 夹具是固定分发包的完整解包副本，测试结束时清理。
after(removeComputerUseFixtures);
const manifest = JSON.parse(
  await readFile(join(current.root, "computer-use-runtime.json"), "utf8"),
) as { sdkEntry: string };

const context = { workspacePath: process.cwd(), workspaceIdentity: "local-workspace" };
const common = {
  context,
  platform: "win32" as const,
  arch: "x64" as const,
  electronVersion: "44.7.0",
  env: { TCODE_APP_VERSION: "0.0.18" } as NodeJS.ProcessEnv,
};
const registered = (overrides: Record<string, unknown> = {}) => ({
  id: "computer-use@tcode-hub",
  name: "computer-use",
  enabled: true,
  marketplace: "tcode-hub",
  source: "marketplace",
  version: current.version,
  rootPath: current.root,
  skillRootCount: 1,
  commandRootCount: 0,
  mcpServerNames: [],
  ...overrides,
});
const serviceOf = (...plugins: Record<string, unknown>[]) => ({
  listPlugins: async () => ({ plugins, diagnostics: [] }) as never,
});

test("前置：夹具是 0.6.6", () => {
  assert.equal(current.version, "0.6.6");
});

test("通过完整校验：ready，投影只含插件版本，不含描述与本机路径", async () => {
  const evaluation = await evaluateEffectiveComputerUseRuntime({
    ...common,
    pluginService: serviceOf(registered()),
  });
  assert.equal(evaluation.state, "ready");
  if (evaluation.state !== "ready") return;
  assert.equal(evaluation.descriptor.pluginVersion, "0.6.6");
  const status = toComputerUseRuntimeStatus(evaluation);
  assert.deepEqual(status, { state: "ready", pluginVersion: "0.6.6" });
  assert.ok(!JSON.stringify(status).includes(current.root));
});

test("客户端版本不满足：unavailable / client_version_unsupported，携带版本事实", async () => {
  for (const env of [{ TCODE_APP_VERSION: "0.0.17" }, {}] as NodeJS.ProcessEnv[]) {
    const evaluation = await evaluateEffectiveComputerUseRuntime({
      ...common,
      env,
      pluginService: serviceOf(registered()),
    });
    assert.equal(evaluation.state, "unavailable");
    if (evaluation.state !== "unavailable") return;
    assert.equal(evaluation.failure.code, "client_version_unsupported");
    assert.match(evaluation.failure.message, /客户端版本/);
    const status = toComputerUseRuntimeStatus(evaluation);
    assert.deepEqual(status, {
      state: "unavailable",
      failure: {
        code: "client_version_unsupported",
        details: { pluginVersion: "0.6.6", minimumClientVersion: "0.0.18" },
      },
    });
    // 投影不带说明文本（可能含异常细节），也不带本机路径。
    assert.ok(!("message" in (status as { failure: object }).failure));
    assert.ok(!JSON.stringify(status).includes(current.root));
  }
});

test("Electron 不兼容：electron_incompatible，携带插件要求的 Electron 版本", async () => {
  const evaluation = await evaluateEffectiveComputerUseRuntime({
    ...common,
    electronVersion: "41.0.3",
    pluginService: serviceOf(registered()),
  });
  assert.equal(evaluation.state, "unavailable");
  if (evaluation.state !== "unavailable") return;
  assert.equal(evaluation.failure.code, "electron_incompatible");
  assert.deepEqual(evaluation.failure.details, {
    pluginVersion: "0.6.6",
    requiredElectronVersion: "44.7.0",
  });
});

test("登记版本与安装包不一致：version_mismatch；装配路径抛出同一原因码", async () => {
  const service = serviceOf(registered({ version: "999.0.0" }));
  const evaluation = await evaluateEffectiveComputerUseRuntime({
    ...common,
    pluginService: service,
  });
  assert.equal(evaluation.state, "unavailable");
  if (evaluation.state !== "unavailable") return;
  assert.equal(evaluation.failure.code, "version_mismatch");
  assert.match(evaluation.failure.message, /登记版本/);
  // 装配与状态查询共用同一校验：同一安装得到同一原因码，既有措辞保持。
  await assert.rejects(
    resolveEffectiveComputerUseRuntime({ ...common, pluginService: service }),
    (error: unknown) =>
      error instanceof Error &&
      (error as { code?: string }).code === "version_mismatch" &&
      /登记版本/.test(error.message),
  );
});

test("安装目录不可读：package_unavailable；原始路径不进入投影", async () => {
  const missingRoot = join(current.root, "..", "不存在的安装目录");
  const evaluation = await evaluateEffectiveComputerUseRuntime({
    ...common,
    pluginService: serviceOf(registered({ rootPath: missingRoot })),
  });
  assert.equal(evaluation.state, "unavailable");
  if (evaluation.state !== "unavailable") return;
  assert.equal(evaluation.failure.code, "package_unavailable");
  const status = toComputerUseRuntimeStatus(evaluation);
  assert.ok(!JSON.stringify(status).includes(missingRoot));
});

test("已登记文件被篡改：integrity_failed；恢复后重新校验为 ready", async () => {
  const target = join(current.root, manifest.sdkEntry);
  const original = await readFile(target);
  try {
    await writeFile(target, "/* 已篡改 */");
    const evaluation = await evaluateEffectiveComputerUseRuntime({
      ...common,
      pluginService: serviceOf(registered()),
    });
    assert.equal(evaluation.state, "unavailable");
    if (evaluation.state !== "unavailable") return;
    assert.equal(evaluation.failure.code, "integrity_failed");
  } finally {
    await writeFile(target, original);
  }
  const restored = await evaluateEffectiveComputerUseRuntime({
    ...common,
    pluginService: serviceOf(registered()),
  });
  assert.equal(restored.state, "ready");
});

test("校验抛出未归类错误：unknown，说明只留在失败记录里", async () => {
  const plugin = registered();
  Object.defineProperty(plugin, "rootPath", {
    get() {
      throw new Error("读取安装目录时出现未预期的错误");
    },
  });
  const evaluation = await evaluateEffectiveComputerUseRuntime({
    ...common,
    pluginService: serviceOf(plugin),
  });
  assert.equal(evaluation.state, "unavailable");
  if (evaluation.state !== "unavailable") return;
  assert.equal(evaluation.failure.code, "unknown");
  assert.match(evaluation.failure.message, /未预期/);
  const status = toComputerUseRuntimeStatus(evaluation);
  assert.deepEqual(status, { state: "unavailable", failure: { code: "unknown" } });
});

test("不适用或无需校验：inactive，且不读取安装包", async () => {
  const inactiveCases: Array<{ name: string; plugins: Record<string, unknown>[] }> = [
    { name: "未安装", plugins: [] },
    { name: "未启用", plugins: [registered({ enabled: false })] },
    { name: "安装包缺失", plugins: [registered({ packageStatus: "missing" })] },
    { name: "个人来源同名插件", plugins: [registered({ id: "computer-use@personal" })] },
  ];
  for (const item of inactiveCases) {
    // 未启用或缺包时即使安装目录损坏也不得被读取，状态只能是 inactive。
    const broken = item.plugins.map((plugin) => ({
      ...plugin,
      rootPath: join(current.root, "..", "不存在的安装目录"),
    }));
    const evaluation = await evaluateEffectiveComputerUseRuntime({
      ...common,
      pluginService: serviceOf(...broken),
    });
    assert.equal(evaluation.state, "inactive", item.name);
    assert.deepEqual(toComputerUseRuntimeStatus(evaluation), { state: "inactive" }, item.name);
  }
});

test("远端 workspace、远端会话与非 Windows：inactive，且不读取本机插件", async () => {
  const mustNotList = { listPlugins: async () => assert.fail("不应读取本机插件") };
  const cases = [
    { ...common, context: { ...context, remoteSessionId: "remote" } },
    {
      ...common,
      context: {
        workspacePath: "/repo",
        workspaceIdentity: buildRemoteWorkspaceIdentity("/repo", {
          kind: "docker",
          container: "dev",
        }),
      },
    },
    { ...common, platform: "darwin" as const },
    { ...common, platform: "linux" as const },
  ];
  for (const input of cases) {
    const evaluation = await evaluateEffectiveComputerUseRuntime({
      ...input,
      pluginService: mustNotList as never,
    });
    assert.deepEqual(evaluation, { state: "inactive" });
  }
});

test("读取插件列表失败不是校验失败：按错误返回，不伪造 unavailable", async () => {
  await assert.rejects(
    evaluateEffectiveComputerUseRuntime({
      ...common,
      pluginService: {
        listPlugins: async () => {
          throw new Error("插件服务暂不可用");
        },
      },
    }),
    /插件服务暂不可用/,
  );
});
