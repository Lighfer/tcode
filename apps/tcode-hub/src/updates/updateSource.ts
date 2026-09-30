import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  isUpdateMetadataName,
  MAX_UPDATE_METADATA_BYTES,
  validateUpdateMetadata,
} from "./updateMetadata.js";
import {
  assertNotCatalogManaged,
  isCatalogManagedPath,
  UpdateSourceError,
} from "./updateSourcePath.js";

const MAX_LISTED_FILES = 2000;

interface UpdateSourceFile {
  path: string;
  size: number;
  modifiedAt: number;
  /** 由其它流程维护的文件，界面上不提供上传与删除。 */
  managedBy?: "catalog";
}

interface UpdateSourceListing {
  files: UpdateSourceFile[];
  truncated: boolean;
}

/**
 * 递归列出静态根目录下的普通文件。只列普通文件、跳过符号链接与点开头的条目
 * （它们无法通过管理接口的路径规则访问）；超过上限时按遍历顺序截断并标记。
 */
export async function listUpdateSourceFiles(staticDir: string): Promise<UpdateSourceListing> {
  const files: UpdateSourceFile[] = [];
  let truncated = false;

  const walk = async (directory: string, prefix: string): Promise<void> => {
    const entries = (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      left.name < right.name ? -1 : 1,
    );
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(join(directory, entry.name), relative);
      } else if (entry.isFile()) {
        if (files.length >= MAX_LISTED_FILES) {
          truncated = true;
          return;
        }
        const info = await stat(join(directory, entry.name));
        files.push({
          path: relative,
          size: info.size,
          modifiedAt: info.mtimeMs,
          ...(isCatalogManagedPath(relative) ? { managedBy: "catalog" as const } : {}),
        });
      }
    }
  };

  await walk(staticDir, "");
  files.sort((left, right) => (left.path < right.path ? -1 : 1));
  return { files, truncated };
}

/**
 * 逐级检查已存在的目录组件：符号链接会让写入越出静态根目录，一律拒绝；
 * 尚不存在的部分留给 mkdir 创建。返回目标文件的绝对路径。
 */
async function resolveTarget(
  staticDir: string,
  segments: readonly string[],
): Promise<{ root: string; target: string }> {
  const root = await realpath(staticDir);
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    const next = join(current, segment);
    const info = await lstat(next).catch(() => null);
    if (!info) break;
    if (info.isSymbolicLink()) {
      throw new UpdateSourceError("invalid-path", `路径不合法: 「${segment}」是符号链接`);
    }
    if (!info.isDirectory()) {
      throw new UpdateSourceError("invalid-path", `路径不合法: 「${segment}」已存在且不是目录`);
    }
    current = next;
  }
  return { root, target: join(root, ...segments) };
}

async function assertWritableFile(target: string): Promise<void> {
  const info = await lstat(target).catch(() => null);
  if (info && !info.isFile()) {
    throw new UpdateSourceError("invalid-path", "路径不合法: 目标已存在且不是普通文件");
  }
}

async function validateMetadataFile(
  stagedFile: string,
  target: string,
  root: string,
): Promise<void> {
  if ((await stat(stagedFile)).size > MAX_UPDATE_METADATA_BYTES) {
    throw new UpdateSourceError("invalid-metadata", "更新元数据文件超过 1 MB");
  }
  const problems = await validateUpdateMetadata(
    await readFile(stagedFile, "utf8"),
    dirname(target),
    root,
  );
  if (problems.length > 0) {
    throw new UpdateSourceError("invalid-metadata", problems.join("；"));
  }
}

/**
 * 把已完整写入暂存位置的文件放进更新源。
 * 元数据文件先校验其引用再落盘，失败时更新源保持原状；落盘用 rename，客户端不会读到写了一半的文件。
 */
export async function installUpdateSourceFile(
  staticDir: string,
  stagedFile: string,
  segments: readonly string[],
): Promise<void> {
  assertNotCatalogManaged(segments);
  const { root, target } = await resolveTarget(staticDir, segments);
  await assertWritableFile(target);
  if (isUpdateMetadataName(segments.at(-1)!)) {
    await validateMetadataFile(stagedFile, target, root);
  }
  await mkdir(dirname(target), { recursive: true });
  await rename(stagedFile, target);
}

/** 删除因文件移除而变空的子目录，直到遇到非空目录或静态根目录。 */
async function pruneEmptyDirectories(root: string, start: string): Promise<void> {
  for (let directory = start; directory !== root; directory = dirname(directory)) {
    if ((await readdir(directory)).length > 0) return;
    await rmdir(directory);
  }
}

export async function deleteUpdateSourceFile(
  staticDir: string,
  segments: readonly string[],
): Promise<void> {
  assertNotCatalogManaged(segments);
  const { root, target } = await resolveTarget(staticDir, segments);
  const info = await lstat(target).catch(() => null);
  if (!info?.isFile()) throw new UpdateSourceError("not-found", "文件不存在");
  await rm(target);
  await pruneEmptyDirectories(root, dirname(target));
}
