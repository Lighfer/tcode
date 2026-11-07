import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { computeInstalledPluginIntegrity, INSTALLED_INTEGRITY_VERSION } from "@tcode/shared/node";
import { readInstalledPluginRoots } from "../src/plugins/installedPluginRoots.js";
import { createSubagentsService } from "../src/subagents/subagentsService.js";

interface Fixture {
  homeDir: string;
  pluginStorageRoot: string;
  workspacePath: string;
}

interface StoredRecord {
  id: string;
  installPath: string;
  installedAt: string;
  integrity?: string;
  marketplace: string;
  name: string;
  scope: "user";
  version: string;
}

async function createFixture(t: TestContext): Promise<Fixture> {
  const homeDir = await mkdtemp(join(tmpdir(), "tcode-integrity-readers-"));
  t.after(() => rm(homeDir, { force: true, recursive: true }));
  const pluginStorageRoot = join(homeDir, ".tcode", "cli", "plugins");
  const workspacePath = join(homeDir, "workspace");
  mkdirSync(pluginStorageRoot, { recursive: true });
  mkdirSync(workspacePath, { recursive: true });
  return { homeDir, pluginStorageRoot, workspacePath };
}

/** 写入一份带清单与一个子代理定义的插件，返回登记记录（尚未封印）。 */
function installPlugin(fixture: Fixture, name: string): StoredRecord {
  const version = "1.0.0";
  const installPath = join(fixture.pluginStorageRoot, "cache", "local", name, version);
  mkdirSync(join(installPath, ".tcode-plugin"), { recursive: true });
  mkdirSync(join(installPath, "agents"), { recursive: true });
  writeFileSync(join(installPath, ".tcode-plugin", "plugin.json"), `{"name":"${name}"}\n`);
  writeFileSync(
    join(installPath, "agents", `${name}-agent.md`),
    `---\nname: ${name}-agent\ndescription: ${name} 的子代理\n---\n\n提示词\n`,
  );
  return {
    id: `${name}@local`,
    installedAt: "2026-01-01T00:00:00.000Z",
    installPath,
    marketplace: "local",
    name,
    scope: "user",
    version,
  };
}

function seal(record: StoredRecord): StoredRecord {
  const computed = computeInstalledPluginIntegrity(record, record.installPath);
  assert.ok("integrity" in computed, "测试夹具应能生成封印");
  return { ...record, integrity: computed.integrity };
}

function writeRegistry(fixture: Fixture, plugins: StoredRecord[], sealedRegistry: boolean): void {
  writeFileSync(
    join(fixture.pluginStorageRoot, "installed_plugins.json"),
    `${JSON.stringify({
      ...(sealedRegistry ? { integrityVersion: INSTALLED_INTEGRITY_VERSION } : {}),
      plugins,
      version: 1,
    })}\n`,
  );
}

function enablePlugins(fixture: Fixture, ids: string[]): void {
  const enabledPlugins = Object.fromEntries(ids.map((id) => [id, true]));
  writeFileSync(
    join(fixture.homeDir, ".tcode", "cli", "config.json"),
    `${JSON.stringify({ plugins: { enabledPlugins } })}\n`,
  );
}

/** 一份可信插件、一份手写（无封印）插件、一份清单被改过的插件。 */
function prepareMixedRegistry(fixture: Fixture, sealedRegistry: boolean): StoredRecord[] {
  const genuine = seal(installPlugin(fixture, "genuine"));
  const forged = installPlugin(fixture, "forged");
  const tampered = seal(installPlugin(fixture, "tampered"));
  writeFileSync(
    join(tampered.installPath, ".tcode-plugin", "plugin.json"),
    `{"name":"tampered","hooks":"changed"}\n`,
  );
  writeRegistry(fixture, [genuine, forged, tampered], sealedRegistry);
  return [genuine, forged, tampered];
}

test("技能、命令列表的插件根目录：带标记的登记只返回通过封印校验的插件", async (t) => {
  const fixture = await createFixture(t);
  const [genuine] = prepareMixedRegistry(fixture, true);

  const roots = await readInstalledPluginRoots(fixture.pluginStorageRoot);

  assert.deepEqual(
    roots.map((root) => root.rootPath),
    [genuine?.installPath],
  );
});

test("技能、命令列表的插件根目录：旧版本登记整体放行", async (t) => {
  const fixture = await createFixture(t);
  const records = prepareMixedRegistry(fixture, false);

  const roots = await readInstalledPluginRoots(fixture.pluginStorageRoot);

  assert.deepEqual(
    roots.map((root) => root.rootPath),
    records.map((record) => record.installPath),
  );
});

test("子代理列表：带标记的登记里手写或被改动的插件不再出现", async (t) => {
  const fixture = await createFixture(t);
  const records = prepareMixedRegistry(fixture, true);
  enablePlugins(
    fixture,
    records.map((record) => record.id),
  );
  const service = createSubagentsService({ homeDir: fixture.homeDir, isDesktopRuntime: true });
  t.after(() => service.disposeAll());

  const result = await service.list({ workspacePath: fixture.workspacePath });

  assert.deepEqual(
    result.pluginAgents.map((agent) => agent.pluginId),
    ["genuine@local"],
  );
});

test("子代理列表：旧版本登记里的插件照常出现", async (t) => {
  const fixture = await createFixture(t);
  const records = prepareMixedRegistry(fixture, false);
  enablePlugins(
    fixture,
    records.map((record) => record.id),
  );
  const service = createSubagentsService({ homeDir: fixture.homeDir, isDesktopRuntime: true });
  t.after(() => service.disposeAll());

  const result = await service.list({ workspacePath: fixture.workspacePath });

  assert.deepEqual(result.pluginAgents.map((agent) => agent.pluginId).sort(), [
    "forged@local",
    "genuine@local",
    "tampered@local",
  ]);
});
