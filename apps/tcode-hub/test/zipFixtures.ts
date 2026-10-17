import { crc32 } from "node:zlib";
import { writeFile } from "node:fs/promises";
import { mkdir, mkdtemp, readdir } from "node:fs/promises";
import { dirname, join, resolve, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import * as yauzl from "yauzl";

export interface ZipFixtureEntry {
  name: string;
  data?: string | Buffer;
  /** 条目的 Unix 文件模式，用于构造符号链接等特殊条目。 */
  unixMode?: number;
  /** 通用标志位，0x1 表示加密。 */
  flags?: number;
}

const FILE_MODE = 0o100644;

/**
 * 直接按 ZIP 规范拼装「仅存储」的压缩包，绕过常见库对危险路径的拦截，
 * 以便构造越界路径、符号链接、加密标记等恶意样本验证发布校验。
 */
export function buildZip(entries: readonly ZipFixtureEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data ?? "");
    const checksum = crc32(data);
    const flags = entry.flags ?? 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((entry.unixMode ?? FILE_MODE) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export async function writeZip(path: string, entries: readonly ZipFixtureEntry[]): Promise<string> {
  await writeFile(path, buildZip(entries));
  return path;
}

export function pluginManifestEntry(
  manifest: Record<string, unknown>,
  directory = "",
  manifestDir = ".claude-plugin",
): ZipFixtureEntry {
  return { name: `${directory}${manifestDir}/plugin.json`, data: JSON.stringify(manifest) };
}

/** 从真实完整包生成隔离夹具；测试修订只改变版本元数据，不伪造可执行文件。 */
export async function prepareComputerUseFixture(nextRevision = false): Promise<{
  root: string;
  archive: string;
  version: string;
}> {
  const repoRoot = resolve(import.meta.dirname, "../../..");
  const artifacts = join(repoRoot, ".codex-runtime/artifacts/computer-use");
  const candidates = (process.env.TCODE_CUA_TEST_ARCHIVE ? [] : await readdir(artifacts))
    .filter((name) => /^computer-use-\d+\.\d+\.\d+-win32-x64\.zip$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const source =
    process.env.TCODE_CUA_TEST_ARCHIVE ??
    (candidates.length ? join(artifacts, candidates.at(-1)!) : undefined);
  if (!source) throw new Error("契约测试需要完整 Computer Use 包，请设置 TCODE_CUA_TEST_ARCHIVE");
  const entries = await new Promise<ZipFixtureEntry[]>((resolveEntries, reject) => {
    yauzl.open(source, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error("无法读取 Computer Use 包"));
      const files: ZipFixtureEntry[] = [];
      zip.on("error", reject);
      zip.on("end", () => resolveEntries(files));
      zip.on("entry", (entry: yauzl.Entry) => {
        if (entry.fileName.endsWith("/")) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return reject(streamError ?? new Error("无法读取包文件"));
          const chunks: Buffer[] = [];
          stream.on("error", reject);
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.on("end", () => {
            files.push({ name: entry.fileName, data: Buffer.concat(chunks) });
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
  const manifestEntry = entries.find((entry) =>
    /(^|\/)computer-use-runtime\.json$/.test(entry.name),
  );
  if (!manifestEntry) throw new Error("完整 Computer Use 包缺少运行时清单");
  const prefix = manifestEntry.name.slice(0, -"computer-use-runtime.json".length);
  const manifest = JSON.parse(Buffer.from(manifestEntry.data!).toString("utf8"));
  if (nextRevision) {
    const version = manifest.pluginVersion.split(".").map(Number);
    version[2] += 1;
    manifest.pluginVersion = version.join(".");
    for (const name of [".tcode-plugin/plugin.json", "package.json"]) {
      const entry = entries.find((item) => item.name === prefix + name);
      if (!entry) throw new Error(`完整包缺少版本文件：${name}`);
      entry.data = JSON.stringify({
        ...JSON.parse(Buffer.from(entry.data!).toString("utf8")),
        version: manifest.pluginVersion,
      });
      manifest.files[name] = createHash("sha256").update(entry.data).digest("hex");
    }
    manifestEntry.data = JSON.stringify(manifest);
  }
  const parent = join(repoRoot, ".codex-runtime/tests/computer-use");
  await mkdir(parent, { recursive: true });
  const target = await mkdtemp(join(parent, "fixture-"));
  const root = join(target, "plugin");
  await mkdir(root);
  for (const entry of entries) {
    if (!entry.name.startsWith(prefix)) continue;
    const name = entry.name.slice(prefix.length);
    if (
      !name ||
      isAbsolute(name) ||
      name.includes("\\") ||
      name.split("/").some((part) => !part || part === "." || part === ".." || part.includes(":"))
    )
      throw new Error("Computer Use 测试包包含无效路径");
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, entry.data ?? "");
  }
  const archive = nextRevision
    ? await writeZip(join(target, "test-revision.zip"), entries)
    : source;
  return { root, archive, version: manifest.pluginVersion };
}
