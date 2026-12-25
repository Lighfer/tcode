import assert from "node:assert/strict";
import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { BUILT_IN_MODEL_DEFAULTS_REVISION, type SubagentDataSyncPayload } from "@tcode/shared";
import { createUserConfigSyncService } from "../src/data-sync/node.js";
import { createSubagentsService } from "../src/subagents/subagentsService.js";

const key = "built-in:built-in:explore";
const model = { providerId: "personal", modelId: "assistant", options: { reasoningLevel: "high" } };
const category = "subagents" as const;
type Override = SubagentDataSyncPayload["builtInModelOverrides"][number];

/** 使用真实的设置、同步和运行时读取入口。每个用例都在独立用户目录落盘。 */
async function setup(t: TestContext) {
  const home = await mkdtempDisposable(join(tmpdir(), "tcode-sync-agents-"));
  const previous = process.env.HOME;
  process.env.HOME = home.path;
  const stateFile = join(home.path, ".tcode", "v2", "agents-state.json");
  const settings = createSubagentsService({ homeDir: home.path });
  const sync = createUserConfigSyncService();
  t.after(async () => {
    settings.disposeAll();
    if (previous === undefined) delete process.env.HOME;
    else process.env.HOME = previous;
    await home.remove();
  });

  async function store(state: object) {
    await mkdir(dirname(stateFile), { recursive: true });
    await writeFile(stateFile, JSON.stringify(state));
  }
  async function load() {
    return JSON.parse(await readFile(stateFile, "utf8"));
  }
  async function apply(value: Omit<Override, "key" | "name">, expectedTargetHash?: string) {
    const result = await sync.importSyncItems({
      category,
      items: [
        expectedTargetHash
          ? { key, mode: "overwrite", expectedTargetHash }
          : { key, mode: "createOnly" },
      ],
      payload: {
        sourceHomeDir: join(home.path, "source"),
        items: [],
        builtInModelOverrides: [{ key, name: "Explore", ...value }],
      },
    });
    assert.equal(result.results.length, 1);
    return result.results[0]!;
  }
  return { home: home.path, stateFile, settings, sync, store, load, apply };
}

test("旧版没有修订号时升级仍保留内置选择，重复读取不改写已迁移状态", async (t) => {
  const { home, stateFile, settings, store, load } = await setup(t);
  const original = {
    builtInModelSelectionOverrides: { Explore: model },
    pluginAgentModelSelectionOverrides: { "plugin:fixture": model },
    disabledAgentIds: ["user:user:writer"],
    unrelated: "keep",
  };
  await store(original);
  const list = () => settings.list({ workspacePath: home, mode: "settingsUserOnly" });
  const result = await list();
  assert.deepEqual(
    result.agents.find((agent) => agent.name === "Explore")?.modelSelectionOverride,
    model,
  );
  assert.deepEqual(await load(), {
    ...original,
    builtInModelDefaultsRevision: BUILT_IN_MODEL_DEFAULTS_REVISION,
  });
  const migrated = await readFile(stateFile, "utf8");
  await list();
  assert.equal(await readFile(stateFile, "utf8"), migrated);
});

test("首次导入内置模型后立即列项、再次导出和新运行时读取均保留选择", async (t) => {
  const { home, sync, load, apply } = await setup(t);
  assert.deepEqual(await apply({ modelSelection: model }), { key, status: "created" });
  const stored = await load();
  const listed = await sync.listSyncItems({ category });
  assert.deepEqual(
    listed.items.map((item) => item.builtInModelOverride),
    [{ modelId: "assistant", reasoningLevel: "high" }],
  );
  assert.equal(stored.builtInModelDefaultsRevision, BUILT_IN_MODEL_DEFAULTS_REVISION);
  const exported = await sync.exportSyncItems({ category, keys: [key] });
  assert.deepEqual(exported.builtInModelOverrides, [
    { key, name: "Explore", modelSelection: model },
  ]);
  const restarted = createSubagentsService({ homeDir: home });
  try {
    const workspace = { workspacePath: join(home, "workspace") };
    await mkdir(workspace.workspacePath);
    await restarted.prepareRuntimeState(workspace);
    const snapshot = await restarted.readRuntimeConfig(workspace);
    assert.equal(snapshot.kind, "ready");
    assert.deepEqual(snapshot.builtInModelSelectionOverrides, { Explore: model });
    assert.equal(snapshot.builtInModelInheritParent, undefined);
  } finally {
    restarted.disposeAll();
  }
});

test("显式跟随主模型可同步，覆盖须核对目标摘要，切换始终保持互斥", async (t) => {
  const { settings, sync, apply, store, load } = await setup(t);
  const other = {
    builtInModelDefaultsRevision: BUILT_IN_MODEL_DEFAULTS_REVISION + 1,
    builtInModelSelectionOverrides: { "general-purpose": model },
    pluginAgentModelSelectionOverrides: { "plugin:fixture": model },
    disabledAgentIds: ["user:user:writer"],
    unrelated: 42,
  };
  await store(other);
  await settings.setBuiltInModelOverride({ agentName: "Explore", inheritParentModel: true });
  const rows = await sync.listSyncItems({ category });
  const row = rows.items.find((item) => item.key === key);
  assert.deepEqual(row?.builtInModelOverride, { modelId: "", inheritParentModel: true });
  const followHash = row?.contentHash;
  assert.ok(followHash);
  const follow = await sync.exportSyncItems({ category, keys: [key] });
  assert.deepEqual(follow.builtInModelOverrides, [
    { key, name: "Explore", inheritParentModel: true },
  ]);
  assert.equal((await apply({ modelSelection: model })).status, "conflict");
  assert.equal((await apply({ modelSelection: model }, followHash)).status, "updated");
  const current = await load();
  assert.deepEqual(current.builtInModelInheritParent, []);
  assert.deepEqual(current.builtInModelSelectionOverrides, {
    "general-purpose": model,
    Explore: model,
  });
  const hashes = await sync.getSyncContentHashes({ category, keys: [key] });
  assert.ok(hashes.hashes[key]);
  assert.notEqual(hashes.hashes[key], followHash);
  assert.equal((await apply({ inheritParentModel: true }, followHash)).status, "conflict");
  assert.deepEqual(await load(), current);
  assert.equal((await apply({ inheritParentModel: true }, hashes.hashes[key])).status, "updated");
  assert.deepEqual(await load(), { ...other, builtInModelInheritParent: ["Explore"] });
  assert.deepEqual(await sync.exportSyncItems({ category, keys: [key] }), follow);
});

test("互斥选项同时出现、选择缺失或模型非法时拒绝导入，不覆盖目标内容", async (t) => {
  const { stateFile, store, apply } = await setup(t);
  await store({
    builtInModelDefaultsRevision: BUILT_IN_MODEL_DEFAULTS_REVISION,
    builtInModelSelectionOverrides: {},
    pluginAgentModelSelectionOverrides: {},
  });
  const before = await readFile(stateFile, "utf8");
  for (const value of [
    { inheritParentModel: true as const, modelSelection: model },
    {},
    { modelSelection: { ...model, modelId: "" } },
    { inheritParentModel: true as const, modelSelection: { ...model, modelId: "" } },
  ]) {
    assert.equal((await apply(value)).status, "failed");
    assert.equal(await readFile(stateFile, "utf8"), before);
  }
});
