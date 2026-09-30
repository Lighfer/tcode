import { crc32 } from "node:zlib";
import { writeFile } from "node:fs/promises";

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
