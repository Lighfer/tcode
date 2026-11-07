import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { encodeHubSkillPackage, skillDigest } from "@tcode/shared/hub-skills-node";
import type { ServiceLogger } from "../src/logger/serviceLogger.js";
import { HubSkillInstaller } from "../src/skills/hubSkillInstaller.js";

const PLATFORM = "win32-x64";
const ENDPOINT = "http://hub.test:51234";

interface Harness {
  home: string;
  installer: HubSkillInstaller;
  warnings: unknown[][];
  publish: (id: string, version: string) => Promise<string>;
}

async function buildPackage(id: string, version: string) {
  const skillText = Buffer.from(`# ${id} ${version}\n`, "utf8");
  const bytes = await encodeHubSkillPackage({
    manifest: {
      schemaVersion: 1,
      id,
      name: id,
      description: `${id} 测试技能`,
      version,
      source: { repository: "https://github.com/example/skill", commit: "a".repeat(40) },
      platform: PLATFORM,
      skillRoot: `plugin/skills/${id}`,
      pluginRoot: "plugin",
      runtimes: {},
      dependencies: [],
      disableArchifyUpdate: false,
      offlineVerified: true,
    },
    files: [
      {
        path: `plugin/skills/${id}/SKILL.md`,
        data: skillText.toString("base64"),
        sha256: skillDigest(skillText),
      },
    ],
  });
  return { bytes, sha256: skillDigest(bytes) };
}

async function createHarness(t: TestContext): Promise<Harness> {
  // 临时目录取真实路径：安装器用逻辑路径与链接的真实路径比较，短路径别名会让回执校验失败。
  const home = await realpath(await mkdtemp(join(tmpdir(), "tcode-hub-skill-")));
  t.after(() => rm(home, { recursive: true, force: true }));

  const packages = new Map<string, Buffer>();
  const warnings: unknown[][] = [];
  const logger: ServiceLogger = {
    debug: () => undefined,
    info: () => undefined,
    warn: (_traceId, ...args) => {
      warnings.push(args);
    },
    error: () => undefined,
  };
  const request = (async (input: string | URL | Request) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const match = /\/api\/v1\/client\/skills\/[a-z0-9-]+\/packages\/([a-f0-9]{64})$/u.exec(
      url.pathname,
    );
    const bytes = match ? packages.get(match[1]) : undefined;
    if (!bytes) return new Response("not found", { status: 404 });
    return new Response(new Uint8Array(bytes));
  }) as typeof fetch;

  return {
    home,
    warnings,
    installer: new HubSkillInstaller({
      home,
      platform: PLATFORM,
      endpoint: () => ENDPOINT,
      request,
      logger,
    }),
    publish: async (id, version) => {
      const built = await buildPackage(id, version);
      packages.set(built.sha256, built.bytes);
      return built.sha256;
    },
  };
}

function versionsDirectory(home: string): string {
  return join(home, ".tcode", "hub-skills", "versions");
}

async function versionNames(home: string): Promise<string[]> {
  const names = await readdir(versionsDirectory(home)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return names.sort();
}

test("卸载 Hub 技能后，版本目录同步回收", async (t) => {
  const { home, installer, publish } = await createHarness(t);
  await installer.install("demo-skill", await publish("demo-skill", "1.0.0"));
  assert.equal((await versionNames(home)).length, 1, "安装后应有一份版本目录");

  await installer.remove("demo-skill");

  assert.deepEqual(await installer.installed(), []);
  assert.deepEqual(await versionNames(home), [], "卸载后不应残留版本目录");
  await assert.rejects(lstat(join(home, ".tcode", "skills", "demo-skill")), { code: "ENOENT" });
});

test("升级 Hub 技能后，只保留新版本的目录", async (t) => {
  const { home, installer, publish } = await createHarness(t);
  await installer.install("demo-skill", await publish("demo-skill", "1.0.0"));
  const [firstDirectory] = await versionNames(home);

  await installer.install("demo-skill", await publish("demo-skill", "1.1.0"));

  const installed = await installer.installed();
  assert.deepEqual(
    installed.map(({ id, version }) => ({ id, version })),
    [{ id: "demo-skill", version: "1.1.0" }],
  );
  const remaining = await versionNames(home);
  assert.equal(remaining.length, 1, "升级后应只剩新版本的目录");
  assert.notEqual(remaining[0], firstDirectory, "保留的应是新版本目录");
});

test("升级因下载失败而中止时，旧版本保持可用且目录保留", async (t) => {
  const { home, installer, publish } = await createHarness(t);
  await installer.install("demo-skill", await publish("demo-skill", "1.0.0"));
  const before = await versionNames(home);

  await assert.rejects(installer.install("demo-skill", "f".repeat(64)), /技能下载失败/u);

  assert.deepEqual(await versionNames(home), before);
  assert.deepEqual(
    (await installer.installed()).map(({ version }) => version),
    ["1.0.0"],
  );
});

test("历史版本遗留的无人引用目录在下一次安装后回收，被引用与自定义内容保留", async (t) => {
  const { home, installer, publish, warnings } = await createHarness(t);
  await installer.install("demo-skill", await publish("demo-skill", "1.0.0"));
  const referenced = (await versionNames(home))[0];

  const versions = versionsDirectory(home);
  const staleDirectory = "old-skill-3f2b8c1e-5d4a-4b7e-9c60-1a2b3c4d5e6f";
  const lookalikeFile = "file-skill-0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  await mkdir(join(versions, staleDirectory), { recursive: true });
  await writeFile(join(versions, staleDirectory, "SKILL.md"), "# 残留\n");
  await mkdir(join(versions, "custom-notes"), { recursive: true });
  await writeFile(join(versions, lookalikeFile), "不是目录，不应被当作版本目录删除\n");

  await installer.install("other-skill", await publish("other-skill", "2.0.0"));

  const remaining = await versionNames(home);
  assert.ok(!remaining.includes(staleDirectory), "无人引用的残留目录应被回收");
  assert.ok(remaining.includes("custom-notes"), "名称不符合版本目录格式的目录不应被触碰");
  assert.ok(remaining.includes(lookalikeFile), "文件形态的同名条目不应被删除");
  assert.ok(remaining.includes(referenced), "仍被技能入口引用的目录必须保留");
  assert.equal(remaining.filter((name) => name.startsWith("other-skill-")).length, 1);
  assert.deepEqual((await installer.installed()).map(({ id }) => id).sort(), [
    "demo-skill",
    "other-skill",
  ]);
  assert.deepEqual(warnings, [], "正常回收不应产生告警");
});
