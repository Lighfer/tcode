import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { HubContext } from "../context.js";
import type { PluginRecord } from "../store/plugins.js";
import { inspectPluginArchive } from "./pluginArchive.js";
import { extractPluginListing } from "./pluginListing.js";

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
async function pruneArchives(pluginsDir: string, name: string, keepFile?: string): Promise<void> {
  const dir = join(pluginsDir, name);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const file of files) {
    if (file !== keepFile) await rm(join(dir, file), { force: true });
  }
  if (keepFile === undefined) await rmdir(dir);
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
    const target = pluginArchiveFile(hub.paths.pluginsDir, info.name, sha256);
    await mkdir(dirname(target), { recursive: true });
    await rename(stagedFile, target);

    hub.plugins.upsert({
      name: info.name,
      version: info.version,
      sha256,
      size,
      archivePath: info.archivePath ?? null,
      category: options.category ?? readManifestCategory(info.manifest) ?? null,
      listing: extractPluginListing(info.manifest),
    });
    await pruneArchives(hub.paths.pluginsDir, info.name, `${sha256}.zip`);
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
