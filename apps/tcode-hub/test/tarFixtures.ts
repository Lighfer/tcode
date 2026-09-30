const BLOCK = 512;

export interface TarFixtureEntry {
  name: string;
  data?: Buffer | string;
  /** tar 类型字符，缺省为普通文件 `0`；目录用 `5`。 */
  type?: string;
  /** 超过 100 字节的名称写入方式，缺省按长度自动选择 PAX。 */
  nameStyle?: "auto" | "pax" | "gnu" | "ustar-prefix";
}

function octal(value: number, length: number): string {
  return `${value.toString(8).padStart(length - 1, "0")}\0`;
}

function headerBlock(name: string, size: number, type: string, prefix = ""): Buffer {
  const header = Buffer.alloc(BLOCK);
  header.write(name, 0, 100, "utf8");
  header.write("0000644\0", 100, 8, "ascii");
  header.write("0000000\0", 108, 8, "ascii");
  header.write("0000000\0", 116, 8, "ascii");
  header.write(octal(size, 12), 124, 12, "ascii");
  header.write(octal(0, 12), 136, 12, "ascii");
  header.fill(0x20, 148, 156);
  header.write(type, 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  header.write(prefix, 345, 155, "utf8");
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return header;
}

function padToBlock(data: Buffer): Buffer[] {
  const rest = (BLOCK - (data.length % BLOCK)) % BLOCK;
  return rest === 0 ? [data] : [data, Buffer.alloc(rest)];
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  const bodyBytes = Buffer.byteLength(body);
  let total = bodyBytes + 1;
  while (bodyBytes + String(total).length !== total) total = bodyBytes + String(total).length;
  return `${total}${body}`;
}

function entryBlocks(entry: TarFixtureEntry): Buffer[] {
  const data = Buffer.from(entry.data ?? "");
  const type = entry.type ?? "0";
  const style =
    entry.nameStyle === undefined || entry.nameStyle === "auto"
      ? Buffer.byteLength(entry.name) > 100
        ? "pax"
        : "plain"
      : entry.nameStyle;
  const truncated = entry.name.slice(0, 100);

  if (style === "pax") {
    const pax = Buffer.from(paxRecord("path", entry.name));
    return [
      headerBlock("PaxHeaders/entry", pax.length, "x"),
      ...padToBlock(pax),
      headerBlock(truncated, data.length, type),
      ...padToBlock(data),
    ];
  }
  if (style === "gnu") {
    const longName = Buffer.from(`${entry.name}\0`);
    return [
      headerBlock("././@LongLink", longName.length, "L"),
      ...padToBlock(longName),
      headerBlock(truncated, data.length, type),
      ...padToBlock(data),
    ];
  }
  if (style === "ustar-prefix") {
    const split = entry.name.lastIndexOf("/");
    return [
      headerBlock(entry.name.slice(split + 1), data.length, type, entry.name.slice(0, split)),
      ...padToBlock(data),
    ];
  }
  return [headerBlock(entry.name, data.length, type), ...padToBlock(data)];
}

export function buildTar(entries: TarFixtureEntry[]): Buffer {
  return Buffer.concat([...entries.flatMap(entryBlocks), Buffer.alloc(BLOCK * 2)]);
}

/** 构造 ELF 头（小端、64 位），只有前 20 字节有意义，后面补零模拟程序正文。 */
export function elfBinary(machine: number, totalSize = 64): Buffer {
  const binary = Buffer.alloc(totalSize);
  binary.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0);
  binary.writeUInt16LE(machine, 18);
  return binary;
}
