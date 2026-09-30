import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import { parse } from "yaml";

/** electron-updater 的更新元数据：latest.yml、latest-mac.yml、latest-linux.yml、preview.yml 等。 */
const UPDATE_METADATA_NAME_PATTERN = /^(latest|preview)[A-Za-z0-9._-]*\.yml$/u;
export const MAX_UPDATE_METADATA_BYTES = 1024 * 1024;
const MAX_REPORTED_PROBLEMS = 5;
const SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/u;

export function isUpdateMetadataName(fileName: string): boolean {
  return UPDATE_METADATA_NAME_PATTERN.test(fileName);
}

interface FileReference {
  url: string;
  sha512: string;
  size?: number;
}

type Extraction = { references: FileReference[]; problems: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toReference(
  source: Record<string, unknown>,
  urlKey: string,
  label: string,
): FileReference | string {
  const url = source[urlKey];
  const sha512 = source.sha512;
  if (typeof url !== "string" || !url.trim()) return `${label}缺少 ${urlKey}`;
  if (typeof sha512 !== "string" || !sha512.trim()) return `${label}（${url}）缺少 sha512`;
  const size = source.size;
  if (size !== undefined && (typeof size !== "number" || !Number.isInteger(size) || size < 0)) {
    return `${label}（${url}）的 size 必须是非负整数`;
  }
  return { url: url.trim(), sha512: sha512.trim(), ...(size === undefined ? {} : { size }) };
}

/** 收集 files 数组与退化格式（顶层 path + sha512）中声明的全部文件，按 url 去重。 */
function extractReferences(document: Record<string, unknown>): Extraction {
  const problems: string[] = [];
  const found = new Map<string, FileReference>();
  const add = (candidate: FileReference | string): void => {
    if (typeof candidate === "string") problems.push(candidate);
    else if (!found.has(candidate.url)) found.set(candidate.url, candidate);
  };

  const { files, path } = document;
  if (files !== undefined) {
    if (!Array.isArray(files) || files.length === 0) {
      problems.push("files 必须是非空数组");
    } else {
      files.forEach((entry, index) => {
        if (isRecord(entry)) add(toReference(entry, "url", `files 第 ${index + 1} 项`));
        else problems.push(`files 第 ${index + 1} 项必须是对象`);
      });
    }
  }
  if (path !== undefined) add(toReference(document, "path", "顶层 path"));
  if (files === undefined && path === undefined) {
    problems.push("缺少 files（或退化格式的顶层 path 与 sha512）");
  }
  return { references: [...found.values()], problems };
}

/** 引用相对元数据文件所在目录解析；不允许协议地址、绝对路径与 `..`，保证只指向同目录树内的已上传文件。 */
function resolveReference(reference: string, directory: string): string | { problem: string } {
  if (SCHEME_PATTERN.test(reference) || reference.startsWith("/") || reference.includes("\\")) {
    return { problem: `引用 ${reference} 必须是相对路径` };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(reference);
  } catch {
    return { problem: `引用 ${reference} 含有非法的百分号编码` };
  }
  const parts = decoded.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.includes("\0"))) {
    return { problem: `引用 ${reference} 含有非法的路径段` };
  }
  return join(directory, ...parts);
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("base64");
}

async function checkReference(
  reference: FileReference,
  directory: string,
  realRoot: string,
): Promise<string | null> {
  const resolved = resolveReference(reference.url, directory);
  if (typeof resolved !== "string") return resolved.problem;

  const info = await lstat(resolved).catch(() => null);
  const real = info?.isFile() ? await realpath(resolved).catch(() => null) : null;
  if (!info?.isFile() || !real || !real.startsWith(realRoot + sep)) {
    return `引用的文件 ${reference.url} 不存在，请先上传它再上传元数据文件`;
  }
  if (reference.size !== undefined && reference.size !== info.size) {
    return `${reference.url} 声明的大小 ${reference.size} 与已上传文件的实际大小 ${info.size} 不一致`;
  }
  if ((await hashFile(resolved)) !== reference.sha512) {
    return `${reference.url} 的 sha512 与已上传文件不一致，请确认上传的是同一个构建产物`;
  }
  return null;
}

/**
 * 校验更新元数据能被客户端正确使用：结构合法，且引用的每个文件都已存在于更新源并与声明一致。
 * 返回问题列表（最多 5 条），为空表示通过。目录不存在时引用必然缺失，因此无需提前创建。
 */
export async function validateUpdateMetadata(
  text: string,
  directory: string,
  staticRoot: string,
): Promise<string[]> {
  let document: unknown;
  try {
    document = parse(text);
  } catch (error) {
    return [
      `不是合法的 YAML: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
    ];
  }
  if (!isRecord(document)) return ["顶层必须是 YAML 映射"];

  const problems: string[] = [];
  const version = document.version;
  if ((typeof version !== "string" && typeof version !== "number") || `${version}`.trim() === "") {
    problems.push("缺少 version");
  }
  const extracted = extractReferences(document);
  problems.push(...extracted.problems);

  const realRoot = await realpath(staticRoot);
  for (const reference of extracted.references) {
    if (problems.length >= MAX_REPORTED_PROBLEMS) break;
    const problem = await checkReference(reference, directory, realRoot);
    if (problem) problems.push(problem);
  }
  return problems.slice(0, MAX_REPORTED_PROBLEMS);
}
