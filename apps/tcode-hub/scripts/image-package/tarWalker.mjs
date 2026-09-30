const BLOCK = 512;
const MAX_METADATA_BYTES = 1024 * 1024;
const UNEXPECTED_END = "tar 流意外结束";

/** 带缓冲的顺序读取器：tar 头与正文都按字节数消费，与上游分块大小无关。 */
class ByteReader {
  constructor(source) {
    this.iterator = source[Symbol.asyncIterator]();
    this.buffer = Buffer.alloc(0);
    /** 已消费的字节数，即下一个待读字节在流中的绝对偏移。 */
    this.offset = 0;
  }

  async fill(minimum) {
    while (this.buffer.length < minimum) {
      const { value, done } = await this.iterator.next();
      if (done) return false;
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    }
    return true;
  }

  take(size) {
    const chunk = this.buffer.subarray(0, size);
    this.buffer = this.buffer.subarray(size);
    this.offset += size;
    return chunk;
  }

  async readExact(size) {
    if (size > 0 && !(await this.fill(size))) throw new Error(UNEXPECTED_END);
    return this.take(size);
  }

  /** 流在条目边界处结束视为正常，返回 null；在头部中途结束则抛错。 */
  async readHeader() {
    return (await this.fill(1)) ? this.readExact(BLOCK) : null;
  }

  async consume(size, onSlice) {
    let remaining = size;
    while (remaining > 0) {
      if (!(await this.fill(1))) throw new Error(UNEXPECTED_END);
      const slice = this.take(Math.min(remaining, this.buffer.length));
      remaining -= slice.length;
      onSlice?.(slice);
    }
  }
}

const paddingOf = (size) => (BLOCK - (size % BLOCK)) % BLOCK;

function parseNumber(header, offset, length) {
  if (header[offset] & 0x80) {
    // GNU 扩展：最高位置 1 表示后续字节是大端二进制数，用于八进制放不下的大小。
    let value = header[offset] & 0x7f;
    for (let index = offset + 1; index < offset + length; index += 1) {
      value = value * 256 + header[index];
    }
    return value;
  }
  const text = parseString(header, offset, length).trim();
  return text === "" ? 0 : Number.parseInt(text, 8);
}

function parseString(header, offset, length) {
  const terminator = header.indexOf(0, offset);
  const end = terminator === -1 ? offset + length : Math.min(terminator, offset + length);
  return header.toString("utf8", offset, end);
}

function verifyChecksum(header) {
  const stored = parseNumber(header, 148, 8);
  let sum = 0;
  for (let index = 0; index < BLOCK; index += 1) {
    sum += index >= 148 && index < 156 ? 0x20 : header[index];
  }
  if (sum !== stored) throw new Error("tar 头校验和不匹配，归档可能已损坏");
}

/** POSIX ustar 把长路径拆成 prefix + name；GNU 格式该区域另作他用，因此只在 ustar 魔数下拼接。 */
function ustarName(header) {
  const name = parseString(header, 0, 100);
  const isPosixUstar = header.toString("ascii", 257, 262) === "ustar" && header[262] === 0;
  const prefix = isPosixUstar ? parseString(header, 345, 155) : "";
  return prefix === "" ? name : `${prefix}/${name}`;
}

function parsePaxRecords(body) {
  const records = {};
  let position = 0;
  while (position < body.length) {
    const space = body.indexOf(0x20, position);
    const length =
      space === -1 ? Number.NaN : Number.parseInt(body.toString("ascii", position, space), 10);
    if (!Number.isInteger(length) || length <= 0) throw new Error("PAX 扩展头格式错误");
    const record = body.toString("utf8", space + 1, position + length - 1);
    const equals = record.indexOf("=");
    if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1);
    position += length;
  }
  return records;
}

async function readMetadataBody(reader, size) {
  if (size > MAX_METADATA_BYTES) throw new Error("tar 扩展头过大");
  const body = Buffer.from(await reader.readExact(size));
  await reader.consume(paddingOf(size));
  return body;
}

/**
 * 顺序遍历 tar 字节流（不落盘、不整体读入内存）。
 *
 * `onEntry(entry)` 返回 sink 时，该条目正文按顺序分块喂给 `sink.write(chunk)`（chunk 只在调用期间有效，
 * 需要保留请自行复制），结束后调用 `sink.end()`；返回 undefined 则跳过正文。
 * entry 含 `name`、`size`、`type`、`linkName` 与 `dataOffset`（正文在流中的绝对偏移）。
 * 支持 ustar 前缀、PAX（`path`/`linkpath`/`size`）与 GNU 长文件名（`L`/`K`）。
 */
export async function walkTar(source, onEntry) {
  const reader = new ByteReader(source);
  let overrides = {};

  for (;;) {
    const header = await reader.readHeader();
    if (header === null || header.every((byte) => byte === 0)) return;
    verifyChecksum(header);

    const type = header[156] === 0 ? "0" : String.fromCharCode(header[156]);
    const declaredSize = parseNumber(header, 124, 12);

    if (type === "x" || type === "g" || type === "L" || type === "K") {
      const body = await readMetadataBody(reader, declaredSize);
      if (type === "x") {
        const records = parsePaxRecords(body);
        overrides = {
          ...overrides,
          path: records.path,
          linkName: records.linkpath,
          size: records.size === undefined ? undefined : Number.parseInt(records.size, 10),
        };
      } else if (type === "L") {
        overrides = { ...overrides, path: parseString(body, 0, body.length) };
      } else if (type === "K") {
        overrides = { ...overrides, linkName: parseString(body, 0, body.length) };
      }
      continue;
    }

    const size = overrides.size ?? declaredSize;
    const entry = {
      name: overrides.path ?? ustarName(header),
      size,
      type,
      linkName: overrides.linkName ?? parseString(header, 157, 100),
      dataOffset: reader.offset,
    };
    overrides = {};

    const sink = await onEntry(entry);
    await reader.consume(size, sink ? (slice) => sink.write(slice) : undefined);
    sink?.end();
    await reader.consume(paddingOf(size));
  }
}
