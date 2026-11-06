import { cp, mkdir, mkdtemp, readFile, rename, rm, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { resolveBundledNpmArchive } from "../../../scripts/source-assets.mjs";
import { extractPrebuiltArchive } from "../../../scripts/prebuilt-binary-extract.mjs";

export const BUNDLED_NPM_VERSION = "11.9.0";
export const BUNDLED_NPM_STAGED_SEGMENTS = ["node-runtime", "npm"];
const REQUIRED_ENTRIES = ["package.json", "bin/npm-cli.js", "bin/npx-cli.js", "LICENSE"];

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
    const pkg = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8"));
    if (
      pkg.name !== "npm" ||
      pkg.version !== archive.version ||
      pkg.license !== archive.license ||
      pkg.engines?.node !== archive.engines?.node ||
      archive.version !== BUNDLED_NPM_VERSION
    )
      throw new Error("随包 npm 内容与固定清单不符");
    const prepared = join(work, "complete");
    // 保留完整依赖、文档和许可证；不生成开发 workspace 的 npm/npx bin 链接。
    await cp(packageRoot, prepared, { recursive: true, dereference: true });
    try {
      await rename(target, backup);
      movedPrevious = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    try {
      await rename(prepared, target);
    } catch (error) {
      if (movedPrevious) {
        try {
          await rename(backup, target);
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
    if (!retainWork) await rm(work, { recursive: true, force: true });
  }
}
