import { createHash } from "node:crypto";
import { createReadStream, type BigIntStats } from "node:fs";
import {
  cp,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  rmdir,
  symlink,
  unlink,
} from "node:fs/promises";
import { dirname, join, resolve, toNamespacedPath, sep } from "node:path";
import { createServiceLogger } from "../logger/serviceLogger.js";

const log = createServiceLogger("directory-import");
interface CreatedEntry {
  path: string;
  stat: BigIntStats;
  digest?: string;
  linkTarget?: string;
}
/** 摘要按流读取，插件大文件不随文件大小占用宿主内存。 */
async function digest(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;
const normalizedLinkTarget = (path: string, target: string) =>
  toNamespacedPath(resolve(dirname(path), target));

/** 硬链接不可用时仍支持原copy语义；wx句柄先取得本次身份，再分块复制并记录已写字节。 */
async function publishFile(
  from: string,
  to: string,
  stat: BigIntStats,
  created: CreatedEntry[],
): Promise<void> {
  const bytes = await digest(from);
  try {
    await link(from, to);
    created.push({ path: to, stat, digest: bytes });
    return;
  } catch (error) {
    if (!["EOPNOTSUPP", "ENOTSUP", "EXDEV", "EPERM"].includes(codeOf(error) ?? "")) throw error;
  }
  const file = await open(to, "wx", Number(stat.mode & 0o777n));
  const hash = createHash("sha256");
  let copyFailed = false;
  try {
    const entry: CreatedEntry = { path: to, stat: await file.stat({ bigint: true }) };
    created.push(entry);
    try {
      await file.chmod(Number(stat.mode & 0o777n));
      entry.stat = await file.stat({ bigint: true });
      for await (const chunk of createReadStream(from)) {
        await file.writeFile(chunk);
        hash.update(chunk);
      }
    } finally {
      // 失败时也只认本句柄已完整写入的块；未确认字节与外部改写均作为冲突保留。
      entry.digest = hash.digest("hex");
    }
  } catch (error) {
    copyFailed = true;
    throw error;
  } finally {
    await file.close().catch((error: unknown) => {
      if (!copyFailed) throw error;
      log.warn(undefined, "插件文件关闭失败，保留原复制错误", {
        path: to,
        errorMessage: String(error),
      });
    });
  }
}

/** 只撤销仍属本次提交的项；目录绝不递归删除，外部新增/替换/原地改写均保留为冲突。 */
async function rollbackCreated(
  entries: readonly CreatedEntry[],
  subtree?: string,
): Promise<string[]> {
  const conflicts: string[] = [];
  for (const entry of [...entries].reverse()) {
    if (subtree && entry.path !== subtree && !entry.path.startsWith(subtree + sep)) continue;
    try {
      const current = await lstat(entry.path, { bigint: true });
      if (
        current.dev !== entry.stat.dev ||
        current.ino !== entry.stat.ino ||
        current.mode !== entry.stat.mode
      ) {
        conflicts.push(entry.path);
        continue;
      }
      if (current.isSymbolicLink()) {
        if (
          entry.linkTarget === undefined ||
          normalizedLinkTarget(entry.path, await readlink(entry.path)) !==
            normalizedLinkTarget(entry.path, entry.linkTarget)
        ) {
          conflicts.push(entry.path);
          continue;
        }
        await unlink(entry.path);
      } else if (current.isDirectory()) await rmdir(entry.path);
      else if (current.isFile() && (await digest(entry.path)) === entry.digest)
        await unlink(entry.path);
      else conflicts.push(entry.path);
    } catch (error) {
      if (codeOf(error) !== "ENOENT") conflicts.push(entry.path);
    }
  }
  return conflicts;
}

/** 主错误保持在前，冲突目录/文件作为现有导入失败反馈的一部分可见。 */
export function ownedImportFailure(error: unknown, conflicts: readonly string[]): Error {
  const message = error instanceof Error ? error.message : String(error);
  return conflicts.length
    ? new Error(
        `${message}；其他操作已修改部分目标，已保留：${[...new Set(conflicts)].join("、")}`,
        { cause: error },
      )
    : error instanceof Error
      ? error
      : new Error(message);
}

/** 收据只引用本次创建项；子目录参数仅缩小回滚范围，不允许触及收据外内容。 */
export interface OwnedDirectoryImportReceipt {
  rollback(subtree?: string): Promise<string[]>;
}

/** 从私有已复制目录排他发布，不移动来源；发生失败只按本次收据撤销公开项。 */
export async function publishDirectoryOwned(
  sourcePath: string,
  targetPath: string,
): Promise<OwnedDirectoryImportReceipt> {
  const created: CreatedEntry[] = [];
  const rollback = (subtree?: string) => rollbackCreated(created, subtree);
  const publish = async (source: string, target: string): Promise<void> => {
    // mkdir/link/symlink都要求目标不存在，不把已出现的foreign目录当成可合并容器。
    await mkdir(target);
    created.push({ path: target, stat: await lstat(target, { bigint: true }) });
    for (const name of await readdir(source)) {
      const from = join(source, name),
        to = join(target, name),
        stat = await lstat(from, { bigint: true });
      if (stat.isSymbolicLink()) {
        const linkTarget = resolve(dirname(from), await readlink(from));
        // 单链接复制复用Node既有平台语义，避免把Windows目录链接误建成文件链接。
        await cp(from, to, { errorOnExist: true, force: false });
        created.push({
          path: to,
          stat: await lstat(to, { bigint: true }),
          linkTarget,
        });
      } else if (stat.isDirectory()) await publish(from, to);
      else if (stat.isFile()) {
        await publishFile(from, to, stat, created);
      } else throw new Error(`插件包含不支持的文件类型：${from}`);
    }
  };

  try {
    await publish(sourcePath, targetPath);
    return { rollback };
  } catch (error) {
    throw ownedImportFailure(error, await rollback());
  }
}

/** 创建调用方明确请求的目录链接，回滚只unlink同身份且同预期目标的链接。 */
export async function createDirectoryLinkOwned(
  sourcePath: string,
  targetPath: string,
): Promise<OwnedDirectoryImportReceipt> {
  const linkTarget = resolve(sourcePath);
  await symlink(linkTarget, targetPath, process.platform === "win32" ? "junction" : "dir");
  const created = [
    { path: targetPath, stat: await lstat(targetPath, { bigint: true }), linkTarget },
  ];
  return { rollback: (subtree?: string) => rollbackCreated(created, subtree) };
}
