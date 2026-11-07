import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  computeInstalledPluginIntegrity,
  INSTALLED_INTEGRITY_VERSION,
  partitionInstalledRecords,
  partitionInstalledRecordsAsync,
  sealLegacyRecords,
} from "./installedPluginIntegrity.js";

interface TestRecord {
  id: string;
  version: string;
  root: string;
  integrity?: string;
}

const SEALED_REGISTRY = { integrityVersion: INSTALLED_INTEGRITY_VERSION };

async function createTempRoot(t: TestContext, prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

function writeManifest(root: string, manifest: object, directory = ".tcode-plugin"): void {
  mkdirSync(join(root, directory), { recursive: true });
  writeFileSync(join(root, directory, "plugin.json"), `${JSON.stringify(manifest)}\n`);
}

function sealed(record: TestRecord): TestRecord {
  const computed = computeInstalledPluginIntegrity(record, record.root);
  assert.ok("integrity" in computed, "测试夹具应能生成封印");
  return { ...record, integrity: computed.integrity };
}

const resolveRoot = (record: TestRecord) => record.root;

test("封印随 id、版本和清单内容变化，并按加载器的清单优先级取文件", async (t) => {
  const root = await createTempRoot(t, "tcode-shared-seal-");
  writeManifest(root, { name: "demo", version: "1.0.0" });
  const record = { id: "demo@local", version: "1.0.0" };

  const first = computeInstalledPluginIntegrity(record, root);
  assert.ok("integrity" in first);
  assert.match(first.integrity, /^[0-9a-f]{64}$/);
  assert.deepEqual(computeInstalledPluginIntegrity(record, root), first);

  assert.notDeepEqual(
    computeInstalledPluginIntegrity({ ...record, version: "1.0.1" }, root),
    first,
  );
  assert.notDeepEqual(
    computeInstalledPluginIntegrity({ ...record, id: "other@local" }, root),
    first,
  );

  // 低优先级清单目录不参与封印：加载器同样只读 .tcode-plugin。
  writeManifest(root, { name: "demo", note: "claude" }, ".claude-plugin");
  assert.deepEqual(computeInstalledPluginIntegrity(record, root), first);

  writeManifest(root, { name: "demo", version: "1.0.0", hooks: "changed" });
  assert.notDeepEqual(computeInstalledPluginIntegrity(record, root), first);
});

test("清单缺失时返回带目录的原因", async (t) => {
  const empty = await createTempRoot(t, "tcode-shared-empty-");

  const computed = computeInstalledPluginIntegrity({ id: "demo@local", version: "1.0.0" }, empty);

  assert.ok("reason" in computed);
  assert.ok(computed.reason.includes(empty));
});

test("没有版本标记的登记整体放行，同步与异步结果一致", async (t) => {
  const root = await createTempRoot(t, "tcode-shared-legacy-");
  const unsealed: TestRecord = { id: "demo@local", root, version: "1.0.0" };

  const records = [unsealed];
  assert.deepEqual(partitionInstalledRecords({}, records, resolveRoot), {
    rejected: [],
    trusted: records,
  });
  assert.deepEqual(await partitionInstalledRecordsAsync({}, records, resolveRoot), {
    rejected: [],
    trusted: records,
  });
});

test("带版本标记的登记只保留通过校验的记录，并给出各自原因", async (t) => {
  const base = await createTempRoot(t, "tcode-shared-sealed-");
  const makeRoot = (name: string, manifest: object | null) => {
    const root = join(base, name);
    mkdirSync(root, { recursive: true });
    if (manifest) writeManifest(root, manifest);
    return root;
  };

  const good = sealed({
    id: "good@local",
    root: makeRoot("good", { name: "good", version: "1.0.0" }),
    version: "1.0.0",
  });
  const unsealed: TestRecord = {
    id: "unsealed@local",
    root: makeRoot("unsealed", { name: "unsealed", version: "1.0.0" }),
    version: "1.0.0",
  };
  const wrongSeal: TestRecord = { ...sealed(unsealed), id: "wrong@local" };
  const nonString = { ...unsealed, id: "nonstring@local", integrity: 7 as never };
  const noManifest = sealed({
    id: "nomanifest@local",
    root: makeRoot("nomanifest", { name: "nomanifest", version: "1.0.0" }),
    version: "1.0.0",
  });
  // 封印生成之后清单消失，等同缓存被清理。
  noManifest.root = makeRoot("nomanifest-gone", null);
  // 清单位置被目录占据：不是“缺失”，读取失败必须带路径上报。
  const unreadable = sealed({
    id: "unreadable@local",
    root: makeRoot("unreadable", { name: "unreadable", version: "1.0.0" }),
    version: "1.0.0",
  });
  unreadable.root = makeRoot("unreadable-dir", null);
  mkdirSync(join(unreadable.root, ".tcode-plugin", "plugin.json"), { recursive: true });

  const records = [good, unsealed, wrongSeal, nonString, noManifest, unreadable];
  const expectedReasons: Array<[string, RegExp]> = [
    ["unsealed@local", /没有完整性封印/],
    ["wrong@local", /不一致/],
    ["nonstring@local", /没有完整性封印/],
    ["nomanifest@local", /缺少清单文件/],
    ["unreadable@local", /读取插件清单失败/],
  ];

  for (const partition of [
    partitionInstalledRecords(SEALED_REGISTRY, records, resolveRoot),
    await partitionInstalledRecordsAsync(SEALED_REGISTRY, records, resolveRoot),
  ]) {
    assert.deepEqual(
      partition.trusted.map((record) => record.id),
      ["good@local"],
    );
    assert.deepEqual(
      partition.rejected.map((item) => item.record.id),
      expectedReasons.map(([id]) => id),
    );
    for (const [id, pattern] of expectedReasons) {
      const reason = partition.rejected.find((item) => item.record.id === id)?.reason ?? "";
      assert.match(reason, pattern, `${id} 的排除原因不符`);
    }
  }
});

test("sealLegacyRecords 只为清单可读且缺少封印的记录补封", async (t) => {
  const base = await createTempRoot(t, "tcode-shared-adopt-");
  const rootOf = (name: string, withManifest: boolean) => {
    const root = join(base, name);
    mkdirSync(root, { recursive: true });
    if (withManifest) writeManifest(root, { name, version: "1.0.0" });
    return root;
  };
  const readable: TestRecord = {
    id: "readable@local",
    root: rootOf("readable", true),
    version: "1.0.0",
  };
  const ghost: TestRecord = { id: "ghost@local", root: rootOf("ghost", false), version: "1.0.0" };
  const keep: TestRecord = {
    id: "keep@local",
    integrity: "keep-existing",
    root: rootOf("keep", true),
    version: "1.0.0",
  };

  const result = sealLegacyRecords([readable, ghost, keep], resolveRoot);

  assert.equal(typeof result[0]?.integrity, "string");
  assert.equal(result[1]?.integrity, undefined);
  assert.equal(result[2]?.integrity, "keep-existing");
  assert.deepEqual(
    partitionInstalledRecords(SEALED_REGISTRY, [result[0] as TestRecord], resolveRoot).trusted.map(
      (record) => record.id,
    ),
    ["readable@local"],
  );
});
