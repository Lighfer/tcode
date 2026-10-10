import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { Context } from "hono";
import type { HubContext } from "../context.js";
import { AdminHttpError } from "./adminError.js";

const MEGABYTE = 1024 * 1024;
/** 管理接口 JSON 与文本请求体的上限。 */
const MAX_TEXT_BODY_BYTES = 10 * MEGABYTE;

function limitMessage(limitBytes: number): string {
  return `请求内容超过上限 ${+(limitBytes / MEGABYTE).toFixed(3)} MB`;
}

/** 声明的 Content-Length 已超限时不必读取请求体。 */
function assertDeclaredLength(c: Context, limitBytes: number): void {
  const declared = Number(c.req.header("content-length"));
  if (Number.isFinite(declared) && declared > limitBytes) {
    throw new AdminHttpError(413, limitMessage(limitBytes));
  }
}

export async function readTextBody(
  c: Context,
  limitBytes: number = MAX_TEXT_BODY_BYTES,
): Promise<string> {
  assertDeclaredLength(c, limitBytes);
  const body = c.req.raw.body as NodeReadableStream<Uint8Array> | null;
  if (!body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > limitBytes) throw new AdminHttpError(413, limitMessage(limitBytes));
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function readJsonBody(c: Context, limitBytes?: number): Promise<unknown> {
  const text = await readTextBody(c, limitBytes);
  try {
    return JSON.parse(text);
  } catch {
    throw new AdminHttpError(400, "请求体不是合法 JSON");
  }
}

interface StagedUpload {
  path: string;
  size: number;
  /** 上传内容的 SHA-512（base64），与 electron-updater 元数据中的 sha512 同一格式。 */
  sha512: string;
  discard(): Promise<void>;
}

/**
 * 把请求体流式写入数据目录内的暂存文件，边写边统计大小与哈希；超过上限立即中止并删除暂存文件。
 * 调用方在内容校验通过后再把它移入目标位置，因此对外提供的文件不会出现写了一半的状态。
 */
export async function stageRequestBody(c: Context, hub: HubContext): Promise<StagedUpload> {
  const limitBytes = hub.config.admin.maxUploadBytes;
  assertDeclaredLength(c, limitBytes);
  const body = c.req.raw.body;
  if (!body) throw new AdminHttpError(400, "上传内容为空");

  await mkdir(hub.paths.uploadsDir, { recursive: true });
  const path = join(hub.paths.uploadsDir, `${randomUUID()}.part`);
  const hash = createHash("sha512");
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > limitBytes) {
        callback(new AdminHttpError(413, limitMessage(limitBytes)));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(body as unknown as NodeReadableStream),
      meter,
      createWriteStream(path, { flags: "wx" }),
    );
    if (size === 0) throw new AdminHttpError(400, "上传内容为空");
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
  return { path, size, sha512: hash.digest("base64"), discard: () => rm(path, { force: true }) };
}

/** 启动时清空上次异常退出遗留的暂存文件；暂存目录只放文件。 */
export async function clearStagedUploads(uploadsDir: string): Promise<void> {
  const names = await readdir(uploadsDir).catch(() => [] as string[]);
  await Promise.all(names.map((name) => rm(join(uploadsDir, name), { force: true })));
}
