import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createMemoryService } from "../src/memory/memoryService.js";
import { copyDataDirectory, setDataBaseDir } from "../src/paths.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const CHILD_SCRIPT = `
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { createConfig } from "./apps/tcode-cli/packages/adapters/src/config/config-factory.ts";
import { resolvePath } from "./apps/tcode-cli/packages/adapters/src/config/file-config.adapter.ts";
import {
  getCliStorageRoot, getPluginStorageRoot, getProjectMemoryCliRoot, getProjectMemoryRoot,
} from "./apps/tcode-cli/packages/bootstrap/src/app/paths.ts";

const payload = JSON.parse(process.env.TCODE_MEMORY_TEST_PAYLOAD);
const { storage } = createConfig({ env: process.env, workingDirectory: process.cwd() }).config;
const cliStorageRoot = getCliStorageRoot(resolvePath(storage.dir));
const memoryCliRoot = getProjectMemoryCliRoot(cliStorageRoot, process.env);
const results = [];
for (const item of payload) {
  const root = getProjectMemoryRoot(memoryCliRoot, item.workspacePath, item.workspaceIdentity);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, "MEMORY.md"), item.content, "utf8");
  results.push({
    root, workspaceId: basename(join(root, "..")),
    plugins: getPluginStorageRoot(cliStorageRoot),
    database: resolvePath(storage.sessionDbPath),
  });
}
process.stdout.write("TCODE_RESULT:" + JSON.stringify(results) + "\\n");
`;

interface ChildMemoryResult {
  root: string;
  workspaceId: string;
  plugins: string;
  database: string;
}

async function runCliMemoryWrite(
  env: Record<string, string | undefined>,
  payload: Array<{ workspacePath: string; workspaceIdentity?: string; content: string }>,
): Promise<ChildMemoryResult[]> {
  const cleanEnv: Record<string, string | undefined> = { ...process.env };
  for (const key of [
    "TCODE_STORAGE_DIR",
    "TCODE_DATA_BASE_DIR",
    "TCODE_HOME",
    "TCODE_BETA",
    "TCODE_ENV",
    "TCODE_RUNTIME_ENV",
  ]) {
    delete cleanEnv[key];
  }
  const childEnv = {
    ...cleanEnv,
    ...env,
    TCODE_MEMORY_TEST_PAYLOAD: JSON.stringify(payload),
  };
  const output = await new Promise<string>((resolvePromise, rejectPromise) => {
    execFile(
      process.execPath,
      ["--import", "tsx", "-e", CHILD_SCRIPT],
      { cwd: REPO_ROOT, env: childEnv, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          rejectPromise(new Error(`${error.message}\n${stderr}`, { cause: error }));
          return;
        }
        resolvePromise(stdout);
      },
    );
  });
  const marker = output.split(/\r?\n/u).find((line) => line.startsWith("TCODE_RESULT:"));
  assert.ok(marker, `子进程未输出结果标记：${output}`);
  return JSON.parse(marker.slice("TCODE_RESULT:".length)) as ChildMemoryResult[];
}

async function withTempDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "tcode-project-memory-"));
  try {
    await run(directory);
  } finally {
    setDataBaseDir(null);
    await rm(directory, { recursive: true, force: true });
  }
}

test("项目记忆：TCODE_STORAGE_DIR 指向的数据目录与桌面服务读取位置一致且优先于家目录", async () => {
  await withTempDirectory(async (root) => {
    const dataBaseDir = join(root, "custom-data");
    const fakeHome = join(root, "fake-home");
    const fakeCodeHome = join(root, "fake-tcode-home");
    const workspacePath = join(root, "工作区 Alpha");
    await mkdir(fakeHome, { recursive: true });
    await mkdir(fakeCodeHome, { recursive: true });

    const [result] = await runCliMemoryWrite(
      {
        TCODE_STORAGE_DIR: join(dataBaseDir, ".tcode"),
        HOME: fakeHome,
        USERPROFILE: fakeHome,
        TCODE_HOME: join(fakeCodeHome, ".tcode"),
      },
      [{ workspacePath, content: "# 来自 CLI 的真实项目记忆\n" }],
    );
    assert.ok(result);
    assert.ok(result.root.startsWith(join(dataBaseDir, ".tcode", "cli")));

    setDataBaseDir(dataBaseDir);
    const service = createMemoryService();
    const catalog = await service.listProjectMemories();
    assert.ok(catalog.some((entry) => entry.id === result.workspaceId));
    const file = await service.readProjectMemoryFile({
      workspaceId: result.workspaceId,
      fileName: "MEMORY.md",
    });
    assert.equal(file.content, "# 来自 CLI 的真实项目记忆\n");

    setDataBaseDir(fakeHome);
    const homeCatalog = await createMemoryService().listProjectMemories();
    assert.equal(homeCatalog.length, 0, "CLI 不应把记忆写到被覆盖的默认家目录");
    assert.equal(
      await readFile(
        join(
          fakeCodeHome,
          ".tcode",
          "cli",
          "memories",
          "projects",
          result.workspaceId,
          "memory",
          "MEMORY.md",
        ),
        "utf8",
      ).catch(() => ""),
      "",
      "TCODE_HOME 不得覆盖显式 TCODE_STORAGE_DIR",
    );
  });
});

test("项目记忆：未设置 TCODE_STORAGE_DIR 时 CLI 默认家目录与默认数据目录对齐", async () => {
  await withTempDirectory(async (root) => {
    const home = join(root, "home");
    await mkdir(home, { recursive: true });
    const [result] = await runCliMemoryWrite({ HOME: home, USERPROFILE: home }, [
      { workspacePath: join(root, "default-workspace"), content: "默认家目录记忆" },
    ]);
    assert.ok(result);
    assert.ok(result.root.startsWith(join(home, ".tcode", "cli")));

    setDataBaseDir(home);
    const service = createMemoryService();
    const file = await service.readProjectMemoryFile({
      workspaceId: result.workspaceId,
      fileName: "MEMORY.md",
    });
    assert.equal(file.content, "默认家目录记忆");
  });
});

test("项目记忆：迁移和重启后仍能读取，随后写入只更新新根，插件和会话库留在原处", async () => {
  await withTempDirectory(async (root) => {
    const home = join(root, "home");
    const next = join(root, "next");
    const bootstrap = join(home, ".tcode", "v2", "setting.json");
    const cliRoot = join(home, ".tcode", "cli");
    const workspacePath = join(root, "工作区");
    await mkdir(dirname(bootstrap), { recursive: true });
    await writeFile(bootstrap, "{}");
    const env = { HOME: home, USERPROFILE: home };
    const [before] = await runCliMemoryWrite(env, [{ workspacePath, content: "迁移之前" }]);
    assert.ok(before);
    assert.equal(before.plugins, join(cliRoot, "plugins"));
    assert.equal(before.database, join(cliRoot, "db", "db.sqlite"));
    await copyDataDirectory(home, next, {
      bootstrapSettingsFile: bootstrap,
      prepareCommit: async () => {},
      commit: async (dataDirectorySelectionId) =>
        writeFile(bootstrap, JSON.stringify({ dataBaseDir: next, dataDirectorySelectionId })),
    });
    setDataBaseDir(JSON.parse(await readFile(bootstrap, "utf8")).dataBaseDir);
    const service = createMemoryService();
    const file = { workspaceId: before.workspaceId, fileName: "MEMORY.md" };
    assert.equal((await service.readProjectMemoryFile(file)).content, "迁移之前");
    const [after] = await runCliMemoryWrite({ ...env, TCODE_DATA_BASE_DIR: next }, [
      { workspacePath, content: "迁移之后" },
    ]);
    assert.ok(after);
    assert.equal(after.workspaceId, before.workspaceId);
    assert.equal(
      after.root,
      join(next, ".tcode", "cli", "memories", "projects", before.workspaceId, "memory"),
    );
    assert.equal(after.plugins, before.plugins);
    assert.equal(after.database, before.database);
    assert.equal((await service.readProjectMemoryFile(file)).content, "迁移之后");
    assert.equal(await readFile(join(before.root, "MEMORY.md"), "utf8"), "迁移之前");
  });
});

test("项目记忆：指定桌面数据目录不覆盖用户在 CLI 中单独配置的插件目录", async () => {
  await withTempDirectory(async (root) => {
    const home = join(root, "home");
    const storage = join(root, "custom-cli");
    const data = join(root, "app-data");
    const [result] = await runCliMemoryWrite(
      { HOME: home, USERPROFILE: home, TCODE_STORAGE_DIR: storage, TCODE_DATA_BASE_DIR: data },
      [{ workspacePath: join(root, "workspace"), content: "单独存储" }],
    );
    assert.ok(result);
    assert.equal(result.plugins, join(storage, "cli", "plugins"));
    assert.equal(
      result.root,
      join(data, ".tcode", "cli", "memories", "projects", result.workspaceId, "memory"),
    );
  });
});

test("项目记忆：Unicode 路径与 workspaceIdentity 生成稳定目录，Windows 路径大小写归并", async () => {
  await withTempDirectory(async (root) => {
    const dataBaseDir = join(root, "data");
    const workspacePath = join(root, "工作区 项目_Ä");
    const upperPath = workstationCaseVariant(workspacePath);
    const results = await runCliMemoryWrite(
      {
        TCODE_STORAGE_DIR: join(dataBaseDir, ".tcode"),
        HOME: join(root, "home"),
        USERPROFILE: join(root, "home"),
      },
      [
        { workspacePath, content: "普通路径记忆" },
        { workspacePath, workspaceIdentity: "remote-workspace-42", content: "远程身份记忆" },
        { workspacePath: upperPath, content: "普通路径记忆" },
      ],
    );
    assert.equal(results.length, 3);
    const [pathResult, identityResult, variantResult] = results;
    assert.ok(pathResult && identityResult && variantResult);
    assert.notEqual(pathResult.workspaceId, identityResult.workspaceId);
    assert.match(identityResult.workspaceId, /^project-[a-f0-9]{16}$/u);
    if (process.platform === "win32") {
      assert.equal(variantResult.workspaceId, pathResult.workspaceId);
      assert.equal(variantResult.root, pathResult.root);
    }

    setDataBaseDir(dataBaseDir);
    const service = createMemoryService();
    const catalog = await service.listProjectMemories();
    assert.ok(catalog.some((entry) => entry.id === pathResult.workspaceId));
    assert.ok(catalog.some((entry) => entry.id === identityResult.workspaceId));
    assert.equal(
      (
        await service.readProjectMemoryFile({
          workspaceId: pathResult.workspaceId,
          fileName: "MEMORY.md",
        })
      ).content,
      "普通路径记忆",
    );
    assert.equal(
      (
        await service.readProjectMemoryFile({
          workspaceId: identityResult.workspaceId,
          fileName: "MEMORY.md",
        })
      ).content,
      "远程身份记忆",
    );
  });
});

function workstationCaseVariant(path: string): string {
  return process.platform === "win32" ? path.toUpperCase() : `${path}-variant`;
}
