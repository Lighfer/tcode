import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".yml": "text/yaml; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".zip": "application/zip",
};

function isInsideOrSame(base: string, target: string): boolean {
  return target === base || target.startsWith(base + sep);
}

type StaticLookup =
  | { kind: "file"; filePath: string; size: number }
  | { kind: "invalid" }
  | { kind: "missing" };

/**
 * 把请求路径解析为根目录内的真实文件。
 * 同时校验字面路径与符号链接解析后的真实路径，防止通过 `..`、编码或链接越出根目录。
 */
export async function lookupFileInRoot(root: string, pathname: string): Promise<StaticLookup> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { kind: "invalid" };
  }
  if (decoded.includes("\0")) return { kind: "invalid" };

  const rootPath = resolve(root);
  const candidate = resolve(rootPath, `.${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
  if (!isInsideOrSame(rootPath, candidate)) return { kind: "invalid" };

  const [realRoot, realCandidate] = await Promise.all([
    realpath(rootPath).catch(() => null),
    realpath(candidate).catch(() => null),
  ]);
  if (!realRoot || !realCandidate) return { kind: "missing" };
  if (!isInsideOrSame(realRoot, realCandidate)) return { kind: "invalid" };

  const info = await stat(realCandidate);
  return info.isFile()
    ? { kind: "file", filePath: realCandidate, size: info.size }
    : { kind: "missing" };
}

interface StaticFileOptions {
  method: string;
  /** 带内容哈希的资源可长期缓存；更新源与元数据必须每次向源站校验。 */
  cacheControl?: string;
  /** 覆盖按扩展名推断的类型，用于按哈希命名、没有扩展名的存储文件。 */
  contentType?: string;
  /** 附加响应头，例如安全头与 Content-Disposition。 */
  headers?: Readonly<Record<string, string>>;
}

/**
 * 以流式响应返回文件。不实现 Range 且不声明 Accept-Ranges：
 * electron-updater 的差分下载会因此明确失败并退回整包下载，内网带宽下整包足够。
 */
export function createFileResponse(
  lookup: Extract<StaticLookup, { kind: "file" }>,
  options: StaticFileOptions,
): Response {
  const headers = {
    "Content-Type":
      options.contentType ??
      CONTENT_TYPES[extname(lookup.filePath).toLowerCase()] ??
      "application/octet-stream",
    "Content-Length": String(lookup.size),
    "Cache-Control": options.cacheControl ?? "no-cache",
    ...options.headers,
  };
  if (options.method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(Readable.toWeb(createReadStream(lookup.filePath)) as ReadableStream, {
    status: 200,
    headers,
  });
}

/** 返回 null 表示文件不存在，由调用方决定继续回退还是返回 404。 */
export async function serveFileFromRoot(
  root: string,
  pathname: string,
  options: StaticFileOptions,
): Promise<Response | null> {
  const lookup = await lookupFileInRoot(root, pathname);
  if (lookup.kind === "invalid") return new Response("Bad Request", { status: 400 });
  if (lookup.kind === "missing") return null;
  return createFileResponse(lookup, options);
}
