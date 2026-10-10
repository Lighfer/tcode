import { mkdir, open, rename, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";

function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error("镜像请求已取消"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error("镜像请求已取消"));
    signal.addEventListener("abort", onAbort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export async function readMirrorResponse(
  request: typeof fetch,
  url: string,
  signal: AbortSignal,
  limit: number,
  write: (bytes: Uint8Array) => Promise<void>,
): Promise<void> {
  const response = await abortable(request(url, { redirect: "error", signal }), signal);
  if (
    !response.ok ||
    response.redirected ||
    (response.url && response.url !== url) ||
    !response.body
  ) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("官方源未返回有效内容");
  }
  if (Number(response.headers.get("content-length")) > limit) {
    void response.body.cancel().catch(() => undefined);
    throw new Error("官方制品超过大小上限");
  }
  const reader = response.body.getReader();
  let size = 0;
  try {
    while (true) {
      const chunk = await abortable(reader.read(), signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error("官方制品超过大小上限");
      await write(chunk.value);
    }
    if (signal.aborted) throw new Error("镜像请求已取消");
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function readMirrorJson(
  request: typeof fetch,
  url: string,
  signal: AbortSignal,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  await readMirrorResponse(request, url, signal, 2 * 1024 * 1024, async (bytes) => {
    chunks.push(Buffer.from(bytes));
  });
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** 下载到私有暂存文件；校验通过前没有可公开读取的正式路径。 */
export async function downloadMirrorFile(options: {
  request: typeof fetch;
  url: string;
  signal: AbortSignal;
  target: string;
  limit: number;
  expectedSha256?: string;
  validate: (file: string) => Promise<void>;
  canCommit: () => boolean;
}): Promise<void> {
  await mkdir(dirname(options.target), { recursive: true });
  const staged = `${options.target}.${randomUUID()}.tmp`;
  const handle = await open(staged, "wx", 0o600);
  const hash = createHash("sha256");
  try {
    await readMirrorResponse(
      options.request,
      options.url,
      options.signal,
      options.limit,
      async (bytes) => {
        hash.update(bytes);
        let offset = 0;
        while (offset < bytes.byteLength)
          offset += (await handle.write(bytes, offset, bytes.byteLength - offset)).bytesWritten;
      },
    );
    await handle.close();
    if (options.expectedSha256 && hash.digest("hex") !== options.expectedSha256)
      throw new Error("官方插件包 SHA-256 校验不符");
    await options.validate(staged);
    if (options.signal.aborted || !options.canCommit())
      throw new Error("镜像配置已改变，取消制品发布");
    await rename(staged, options.target);
  } finally {
    await handle.close().catch(() => undefined);
    await unlink(staged).catch(() => undefined);
  }
}
