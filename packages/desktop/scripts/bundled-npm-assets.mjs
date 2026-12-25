import { mkdir, mkdtemp, readFile, rename, rm, lstat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { resolveBundledNpmArchive } from "../../../scripts/source-assets.mjs";
import { extractPrebuiltArchive } from "../../../scripts/prebuilt-binary-extract.mjs";

export const BUNDLED_NPM_VERSION = "11.9.0";
export const BUNDLED_NPM_STAGED_SEGMENTS = ["node-runtime", "npm"];
const REQUIRED_ENTRIES = ["package.json", "bin/npm-cli.js", "bin/npx-cli.js", "LICENSE"];
const NPM_RUN_SCRIPT_SPAWN_ARGS = [
  "node_modules",
  "@npmcli",
  "run-script",
  "lib",
  "make-spawn-args.js",
];
const NPM_RUN_SCRIPT_SPAWN_OPTIONS = `  const spawnOpts = {
    env: spawnEnv,
    stdioString,
    stdio,
    cwd: path,
    shell: scriptShell,
  }`;
const NPM_RUN_SCRIPT_HIDDEN_SPAWN_OPTIONS = `  const spawnOpts = {
    env: spawnEnv,
    stdioString,
    stdio,
    cwd: path,
    shell: scriptShell,
    // TCode 修改：外层隐藏参数不递归；Electron Node 的 npm 子 shell 需单独隐藏空白窗口。
    windowsHide: process.platform === 'win32' && process.versions.electron !== undefined,
  }`;

/** Windows 刚解包的文件可能仍有短时占用。只重试重命名，持续失败交由原事务回滚。 */
async function renameNpmDirectory(from, to) {
  const waits = [50, 100, 200, 400, 800];
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (
        process.platform !== "win32" ||
        !["EPERM", "EBUSY"].includes(error.code) ||
        attempt >= waits.length
      )
        throw error;
      await delay(waits[attempt]);
    }
  }
}

/**
 * 从声明的完整固定 npm 归档生成 MCP 回退资源，不联网、不使用开发 npm 或任务工具链。
 * 临时解包与替换目录仅归本次调用持有；失败保留上次完整资源，不提交半份 npm。
 */
export async function stageBundledNpm({
  glmDir,
  repoRoot = resolve(import.meta.dirname, "../../.."),
}) {
  const archive = await resolveBundledNpmArchive({ repoRoot });
  const parent = join(glmDir, ...BUNDLED_NPM_STAGED_SEGMENTS.slice(0, -1));
  await mkdir(parent, { recursive: true });
  const work = await mkdtemp(join(parent, ".npm-stage-"));
  const target = join(glmDir, ...BUNDLED_NPM_STAGED_SEGMENTS);
  const backup = join(work, "previous");
  let movedPrevious = false;
  let retainWork = false;
  try {
    extractPrebuiltArchive({
      archiveExt: "tgz",
      archivePath: archive.path,
      cwd: work,
      extractDir: work,
    });
    const packageRoot = join(work, "package");
    for (const name of REQUIRED_ENTRIES)
      if (!(await lstat(join(packageRoot, ...name.split("/")))).isFile())
        throw new Error(`随包 npm 入口不是文件：${name}`);
    await patchNpmRunScriptWindowsHide(packageRoot);
    const pkg = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8"));
    if (
      pkg.name !== "npm" ||
      pkg.version !== archive.version ||
      pkg.license !== archive.license ||
      pkg.engines?.node !== archive.engines?.node ||
      archive.version !== BUNDLED_NPM_VERSION
    )
      throw new Error("随包 npm 内容与固定清单不符");
    // 固定归档已在目标同卷完整展开，直接提交核验过的目录，避免重复复制所有依赖。
    try {
      await renameNpmDirectory(target, backup);
      movedPrevious = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    try {
      await renameNpmDirectory(packageRoot, target);
    } catch (error) {
      if (movedPrevious) {
        try {
          await renameNpmDirectory(backup, target);
        } catch (rollbackError) {
          retainWork = true;
          throw new AggregateError(
            [error, rollbackError],
            `随包 npm 替换及恢复失败，原资源保留于 ${backup}`,
          );
        }
      }
      throw error;
    }
    return target;
  } finally {
    if (!retainWork) await rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function patchNpmRunScriptWindowsHide(packageRoot) {
  const sourcePath = join(packageRoot, ...NPM_RUN_SCRIPT_SPAWN_ARGS);
  const source = await readFile(sourcePath, "utf8");
  if (source.split(NPM_RUN_SCRIPT_SPAWN_OPTIONS).length !== 2) {
    throw new Error(
      "[bundled-npm] expected one run-script spawn-options block; review the npm patch",
    );
  }
  await writeFile(
    sourcePath,
    source.replace(NPM_RUN_SCRIPT_SPAWN_OPTIONS, NPM_RUN_SCRIPT_HIDDEN_SPAWN_OPTIONS),
  );
}
