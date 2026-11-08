import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { HubContext } from "../context.js";
import type { PluginRecord } from "../store/plugins.js";
import { inspectPluginArchive } from "./pluginArchive.js";
import { extractPluginListing } from "./pluginListing.js";
import {
  assertComputerUseArchiveIdentity,
  ComputerUsePublishConflictError,
  isModernComputerUseVersion,
} from "./computerUseCompatibility.js";

const STAGING_DIR_NAME = ".staging";

interface PublishPluginOptions {
  /** 压缩包内的插件目录，压缩包里有多个插件时用于指定。 */
  path?: string;
  category?: string;
}

/** 包文件按 sha256 寻址：同一插件的新旧版本互不覆盖，客户端下载地址天然不可变。 */
export function pluginArchiveFile(pluginsDir: string, name: string, sha256: string): string {
  return join(pluginsDir, name, `${sha256}.zip`);
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function readManifestCategory(manifest: Record<string, unknown>): string | undefined {
  return typeof manifest.category === "string" && manifest.category.trim()
    ? manifest.category.trim()
    : undefined;
}

/**
 * 删除插件目录下除 keepFile 以外的所有包文件；没有需要保留的文件时一并移除空目录。
 * 按目录清理而不是按记录清理：某次删除失败留下的旧包会在下一次发布或下架时被回收。
 */
async function pruneArchives(
  pluginsDir: string,
  name: string,
  keepFiles?: ReadonlySet<string>,
): Promise<void> {
  const dir = join(pluginsDir, name);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const file of files) {
    if (!keepFiles?.has(file)) await rm(join(dir, file), { force: true });
  }
  if (keepFiles === undefined) await rmdir(dir);
}

/**
 * 发布插件包：先复制到暂存文件，校验与计算哈希都针对这份副本，
 * 保证登记的 sha256 与实际对外提供的字节一致，再原子移入正式位置。
 */
export async function publishPlugin(
  hub: HubContext,
  sourceZip: string,
  options: PublishPluginOptions = {},
): Promise<PluginRecord> {
  const stagingDir = join(hub.paths.pluginsDir, STAGING_DIR_NAME);
  await mkdir(stagingDir, { recursive: true });
  const stagedFile = join(stagingDir, `${process.pid}-${Date.now()}.zip`);
  await copyFile(sourceZip, stagedFile);
  try {
    const info = await inspectPluginArchive(stagedFile, { path: options.path });
    const [sha256, { size }] = await Promise.all([hashFile(stagedFile), stat(stagedFile)]);
    if (info.name === "computer-use") {
      assertComputerUseArchiveIdentity(info.version, sha256);
      const existing = hub.plugins.getComputerUseVersion(info.version);
      if (existing && existing.sha256 !== sha256)
        throw new ComputerUsePublishConflictError(
          "Computer Use 同版本不同字节不能替换已登记分发包",
        );
      // 旧 Hub 只有当前记录；先核真实旧 ZIP，再把必要兼容版本登记，不能凭数据库版本猜测。
      const previous = hub.plugins.get("computer-use");
      if (!hub.plugins.getComputerUseVersion("0.6.5") && previous?.version === "0.6.5") {
        const archive = pluginArchiveFile(hub.paths.pluginsDir, previous.name, previous.sha256);
        const oldInfo = await inspectPluginArchive(archive, {
          path: previous.archivePath ?? undefined,
        });
        const oldSha256 = await hashFile(archive);
        assertComputerUseArchiveIdentity(oldInfo.version, oldSha256);
        if (
          oldSha256 !== previous.sha256 ||
          oldInfo.version !== previous.version ||
          !oldInfo.computerUse
        )
          throw new Error("既有 Computer Use 旧包与登记不符，保留旧版并停止发布");
        hub.plugins.rememberComputerUse(previous, oldInfo.computerUse);
      }
      if (isModernComputerUseVersion(info.version) && !hub.plugins.getComputerUseVersion("0.6.5"))
        throw new ComputerUsePublishConflictError(
          `发布 Computer Use ${info.version} 前必须先登记完整原字节 0.6.5`,
        );
      if (isModernComputerUseVersion(info.version)) {
        const legacy = hub.plugins.getComputerUseVersion("0.6.5")!;
        if (
          (await hashFile(pluginArchiveFile(hub.paths.pluginsDir, legacy.name, legacy.sha256))) !==
          legacy.sha256
        )
          throw new Error("Computer Use 旧兼容包已损坏，停止新版本发布并保留登记");
      }
    }
    const target = pluginArchiveFile(hub.paths.pluginsDir, info.name, sha256);
    await mkdir(dirname(target), { recursive: true });
    await rename(stagedFile, target);

    const record = {
      name: info.name,
      version: info.version,
      sha256,
      size,
      archivePath: info.archivePath ?? null,
      category: options.category ?? readManifestCategory(info.manifest) ?? null,
      listing: extractPluginListing(info.manifest),
    };
    if (info.computerUse) {
      hub.db.exec("BEGIN");
      try {
        hub.plugins.upsert(record);
        hub.plugins.rememberComputerUse(hub.plugins.get(info.name)!, info.computerUse);
        hub.db.exec("COMMIT");
      } catch (error) {
        hub.db.exec("ROLLBACK");
        throw error;
      }
    } else hub.plugins.upsert(record);
    const keepFiles = new Set([`${sha256}.zip`]);
    if (info.name === "computer-use")
      for (const retained of hub.plugins.computerUseVersions())
        keepFiles.add(`${retained.sha256}.zip`);
    await pruneArchives(hub.paths.pluginsDir, info.name, keepFiles);
    return hub.plugins.get(info.name)!;
  } finally {
    await rm(stagedFile, { force: true });
  }
}

/** 下架插件并删除包文件；返回 false 表示该插件本就未发布。 */
export async function unpublishPlugin(hub: HubContext, name: string): Promise<boolean> {
  if (!hub.plugins.remove(name)) return false;
  await pruneArchives(hub.paths.pluginsDir, name);
  return true;
}
