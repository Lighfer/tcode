import * as yauzl from "yauzl";
import { createHash } from "node:crypto";
import {
  readComputerUseCompatibility,
  type ComputerUseCompatibility,
} from "./computerUseCompatibility.js";

export const PLUGIN_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;

// 与客户端安装时的解压限制保持一致，避免发布出客户端装不上的插件包。
const MAX_ENTRIES = 20_000;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const DEFAULT_VERSION = "0.0.0";
const MANIFEST_PATHS = [
  ".tcode-plugin/plugin.json",
  // 官方 ZCode 制品保留原清单；只兼容本地内容，不接回官方运行时服务。
  ".zcode-plugin/plugin.json",
  ".claude-plugin/plugin.json",
  ".codex-plugin/plugin.json",
] as const;

/** 压缩包不满足发布要求（不是合法 zip、结构或大小越界、清单缺失等），区别于磁盘故障等内部错误。 */
export class PluginArchiveError extends Error {}

interface PluginArchiveInfo {
  name: string;
  version: string;
  /** 仅当发布时显式指定了压缩包内的插件目录才有值。 */
  archivePath?: string;
  manifest: Record<string, unknown>;
  computerUse?: ComputerUseCompatibility;
}

interface ArchiveIndex {
  files: Map<string, yauzl.Entry>;
  topLevelSegments: Set<string>;
}

/** 与客户端 zip 解压相同的路径安全规则：拒绝绝对路径、盘符、反斜杠与 `.`/`..` 段。 */
function normalizeArchivePath(path: string): string {
  const trimmed = path.replace(/\/+$/u, "");
  if (
    !trimmed ||
    path.includes("\0") ||
    path.includes("\\") ||
    path.startsWith("/") ||
    /^[a-zA-Z]:/u.test(path) ||
    trimmed.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(`压缩包含有不安全的路径: ${path}`);
  }
  return trimmed;
}

function classifyEntry(entry: yauzl.Entry): "file" | "directory" {
  if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
    throw new Error(`不支持加密的压缩条目: ${entry.fileName}`);
  }
  const fileType = (entry.externalFileAttributes >>> 16) & 0o170000;
  if (fileType === 0o120000) throw new Error(`不支持符号链接: ${entry.fileName}`);
  if (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
    throw new Error(`不支持的压缩条目类型: ${entry.fileName}`);
  }
  return fileType === 0o040000 || entry.fileName.endsWith("/") ? "directory" : "file";
}

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolveOpen, rejectOpen) => {
    // 索引完成后还要读取清单，因此由调用方在 finally 中显式关闭，而不是遍历结束即自动关闭。
    yauzl.open(
      path,
      { lazyEntries: true, validateEntrySizes: true, autoClose: false },
      (error, zip) => {
        if (error || !zip) rejectOpen(error ?? new Error("无法打开压缩包"));
        else resolveOpen(zip);
      },
    );
  });
}

function indexArchive(zip: yauzl.ZipFile): Promise<ArchiveIndex> {
  return new Promise((resolveIndex, rejectIndex) => {
    const index: ArchiveIndex = { files: new Map(), topLevelSegments: new Set() };
    let entryCount = 0;
    let totalBytes = 0;
    zip.once("error", rejectIndex);
    zip.once("end", () => resolveIndex(index));
    zip.on("entry", (entry: yauzl.Entry) => {
      try {
        entryCount += 1;
        if (entryCount > MAX_ENTRIES) throw new Error(`压缩包条目过多（上限 ${MAX_ENTRIES}）`);
        const path = normalizeArchivePath(entry.fileName);
        index.topLevelSegments.add(path.split("/")[0]!);
        if (classifyEntry(entry) === "file") {
          if (entry.uncompressedSize > MAX_FILE_BYTES) {
            throw new Error(
              `压缩包内单个文件超过 ${MAX_FILE_BYTES / 1024 / 1024} MB: ${entry.fileName}`,
            );
          }
          totalBytes += entry.uncompressedSize;
          if (totalBytes > MAX_TOTAL_BYTES) {
            throw new Error(`压缩包解压后总量超过 ${MAX_TOTAL_BYTES / 1024 / 1024} MB`);
          }
          index.files.set(path, entry);
        }
        zip.readEntry();
      } catch (error) {
        rejectIndex(error);
      }
    });
    zip.readEntry();
  });
}

function readEntryText(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<string> {
  return new Promise((resolveText, rejectText) => {
    if (entry.uncompressedSize > MAX_MANIFEST_BYTES) {
      rejectText(new Error("插件清单超过 1 MB"));
      return;
    }
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        rejectText(error ?? new Error(`无法读取压缩条目: ${entry.fileName}`));
        return;
      }
      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.once("error", rejectText);
      stream.once("end", () => resolveText(Buffer.concat(chunks).toString("utf8")));
    });
  });
}

function findManifestEntry(index: ArchiveIndex, prefix: string): yauzl.Entry | undefined {
  for (const manifestPath of MANIFEST_PATHS) {
    const entry = index.files.get(`${prefix}${manifestPath}`);
    if (entry) return entry;
  }
  return undefined;
}

function hasFilesUnder(index: ArchiveIndex, prefix: string): boolean {
  return [...index.files.keys()].some((path) => path.startsWith(prefix));
}

/**
 * 按客户端确定插件根目录的顺序定位：显式目录优先；其次压缩包根含插件清单；
 * 最后是只有唯一顶层目录（GitHub 仓库压缩包的形态）时取该目录。
 */
function resolveRootPrefix(index: ArchiveIndex, explicitPath: string | undefined): string {
  if (explicitPath !== undefined) {
    const prefix = `${explicitPath}/`;
    if (!hasFilesUnder(index, prefix)) throw new Error(`压缩包内不存在目录: ${explicitPath}`);
    return prefix;
  }
  if (findManifestEntry(index, "")) return "";
  if (index.topLevelSegments.size === 1) {
    const prefix = `${[...index.topLevelSegments][0]}/`;
    if (hasFilesUnder(index, prefix)) return prefix;
  }
  throw new Error(
    "压缩包根目录没有插件清单，且不是仅含一个顶层目录的结构，请用 --path 指定插件目录",
  );
}

function parseManifest(text: string): {
  manifest: Record<string, unknown>;
  name: string;
  version: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("插件清单不是合法的 JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("插件清单必须是 JSON 对象");
  }
  const manifest = parsed as Record<string, unknown>;
  const name = manifest.name;
  if (typeof name !== "string" || !PLUGIN_NAME_PATTERN.test(name)) {
    throw new Error(
      `插件清单的 name 必须匹配 ${PLUGIN_NAME_PATTERN}，当前值: ${JSON.stringify(name)}`,
    );
  }
  const version =
    typeof manifest.version === "string" && manifest.version.trim()
      ? manifest.version.trim()
      : DEFAULT_VERSION;
  return { manifest, name, version };
}

async function readArchiveInfo(
  zipPath: string,
  options: { path?: string },
): Promise<PluginArchiveInfo> {
  const zip = await openZip(zipPath);
  try {
    const index = await indexArchive(zip);
    const explicitPath =
      options.path === undefined ? undefined : normalizeArchivePath(options.path);
    const prefix = resolveRootPrefix(index, explicitPath);
    const manifestEntry = findManifestEntry(index, prefix);
    if (!manifestEntry) {
      throw new Error(`插件目录下没有插件清单（查找 ${MANIFEST_PATHS.join("、")}）`);
    }
    const { manifest, name, version } = parseManifest(await readEntryText(zip, manifestEntry));
    const computerUse =
      name === "computer-use"
        ? await readComputerUseCompatibility({
            version,
            readText: async (path) => {
              const entry = index.files.get(`${prefix}${path}`);
              if (!entry) throw new Error(`Computer Use 缺少文件：${path}`);
              return readEntryText(zip, entry);
            },
            hashFile: async (path) => {
              const entry = index.files.get(`${prefix}${path}`);
              if (!entry) throw new Error(`Computer Use 缺少文件：${path}`);
              return new Promise<string>((resolveHash, reject) =>
                zip.openReadStream(entry, (error, stream) => {
                  if (error || !stream) {
                    reject(error ?? new Error("读取插件文件失败"));
                    return;
                  }
                  const hash = createHash("sha256");
                  stream.on("data", (chunk) => hash.update(chunk));
                  stream.once("error", reject);
                  stream.once("end", () => resolveHash(hash.digest("hex")));
                }),
              );
            },
          })
        : undefined;
    return {
      name,
      version,
      manifest,
      ...(computerUse ? { computerUse } : {}),
      ...(explicitPath ? { archivePath: explicitPath } : {}),
    };
  } finally {
    zip.close();
  }
}

/**
 * 校验插件压缩包并读取其清单；任何客户端安装时会拒绝的结构在发布阶段即报错。
 * 读取压缩包过程中的任何失败（含 zip 库对损坏文件的报错）都归为校验失败，并保留原始原因。
 */
export async function inspectPluginArchive(
  zipPath: string,
  options: { path?: string } = {},
): Promise<PluginArchiveInfo> {
  try {
    return await readArchiveInfo(zipPath, options);
  } catch (error) {
    if (error instanceof PluginArchiveError) throw error;
    throw new PluginArchiveError(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
  }
}
