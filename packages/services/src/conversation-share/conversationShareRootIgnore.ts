import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ServiceLogger } from "../logger/serviceLogger.js";

/**
 * 导入目录里的忽略规则：只忽略目录自身的全部内容，包括这个文件本身。
 * 这是缓存类目录常用的做法，不需要改动工作区已有的 `.gitignore` 或 `.git/info/exclude`。
 */
const SHARE_ROOT_IGNORE_CONTENT = "*\n";

/**
 * 在 `.tcode-share` 目录内补写 `.gitignore`，让导入的会话快照与附件不出现在工作区的 `git status`。
 *
 * 调用方必须先创建 `shareRoot`。已存在的文件不覆盖（用户改过，或已写入过），所以旧版本
 * 导入留下的目录会在下一次导入时补上。忽略文件只是附带的整洁性保护：写入失败只记 warn，
 * 不能因此让一次已经通过校验的导入失败。
 */
export async function ensureShareRootGitIgnore(
  shareRoot: string,
  logger: ServiceLogger,
): Promise<void> {
  const ignorePath = join(shareRoot, ".gitignore");

  try {
    await writeFile(ignorePath, SHARE_ROOT_IGNORE_CONTENT, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;

    logger.warn(undefined, "conversation share import ignore file write failed", {
      ignorePath,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
