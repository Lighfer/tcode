import { lstat, readdir, rmdir, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isManagedWorktreeBucket } from "@tcode/shared/managed-worktree";

export interface ManagedDirectory {
  path: string;
  bucket: string;
  name: string;
}

/** 受管根目录下的 `<bucket>/<name>` 目录；不跟随符号链接/重解析点，bucket 名不合规的目录忽略。 */
export async function listManagedDirectories(realManagedRoot: string): Promise<ManagedDirectory[]> {
  const directories: ManagedDirectory[] = [];
  const buckets = await readdir(realManagedRoot, { withFileTypes: true }).catch(() => []);
  for (const bucket of buckets) {
    if (!bucket.isDirectory() || bucket.isSymbolicLink() || !isManagedWorktreeBucket(bucket.name)) {
      continue;
    }
    const bucketDir = join(realManagedRoot, bucket.name);
    const entries = await readdir(bucketDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries)
      if (entry.isDirectory() && !entry.isSymbolicLink())
        directories.push({
          path: join(bucketDir, entry.name),
          bucket: bucket.name,
          name: entry.name,
        });
  }
  return directories;
}

export async function isRealDirectory(path: string): Promise<boolean> {
  const info = await lstat(path).catch(() => null);
  return Boolean(info && info.isDirectory() && !info.isSymbolicLink());
}

/** 删除未完成的受管目录只允许是空目录；含任何未知文件时不能证明可清理，不列为残留目录。 */
export async function isEmptyDirectory(path: string): Promise<boolean> {
  const entries = await readdir(path).catch(() => null);
  return entries !== null && entries.length === 0;
}

/** 源仓库缺失的目录删除时逐项 lstat，不跟随嵌套符号链接/重解析点，只移除链接本身。 */
export async function removeDirectoryTree(root: string): Promise<void> {
  if (!(await isRealDirectory(root))) {
    throw new Error(`拒绝删除符号链接或非目录路径: ${root}`);
  }
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const child = join(root, entry.name);
    const childInfo = await lstat(child);
    if (childInfo.isSymbolicLink()) {
      await unlink(child);
    } else if (childInfo.isDirectory()) {
      await removeDirectoryTree(child);
    } else {
      await unlink(child);
    }
  }
  await rmdir(root);
}

/** 删除孤儿受管目录后收口空 bucket；非空保留现场。 */
export async function removeEmptyParentDirectory(path: string): Promise<void> {
  await rmdir(dirname(path)).catch(() => undefined);
}
