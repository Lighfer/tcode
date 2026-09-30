import { BUILTIN_RELEASE_URL_PATH } from "../config.js";

const MAX_SEGMENTS = 8;
const MAX_SEGMENT_LENGTH = 200;
const MAX_PATH_LENGTH = 512;
const SEGMENT_PATTERN = /^[A-Za-z0-9._+@() -]+$/u;
/** 首段为该名称的路径归管理台使用（页面与接口），放进更新源也无法被访问到。 */
const ADMIN_RESERVED_SEGMENT = "admin";
const CATALOG_MANAGED_PATH = BUILTIN_RELEASE_URL_PATH.slice(1);

export type UpdateSourceErrorKind = "invalid-path" | "reserved" | "not-found" | "invalid-metadata";

export class UpdateSourceError extends Error {
  constructor(
    readonly kind: UpdateSourceErrorKind,
    message: string,
  ) {
    super(message);
  }
}

function invalidPath(reason: string): UpdateSourceError {
  return new UpdateSourceError("invalid-path", `路径不合法: ${reason}`);
}

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw invalidPath("包含非法的百分号编码");
  }
}

function assertValidSegment(segment: string): void {
  if (!segment) throw invalidPath("包含空段");
  if (segment.length > MAX_SEGMENT_LENGTH)
    throw invalidPath(`单段超过 ${MAX_SEGMENT_LENGTH} 个字符`);
  if (!SEGMENT_PATTERN.test(segment)) {
    throw invalidPath(
      `「${segment}」含有不允许的字符，只允许英文字母、数字与 . _ + @ ( ) - 及空格`,
    );
  }
  if (/^[. ]|[. ]$/u.test(segment)) throw invalidPath(`「${segment}」不能以点或空格开头或结尾`);
}

/**
 * 把管理接口路径中前缀之后、尚未解码的部分解析为经过校验的路径段。
 * 先按原始 `/` 切分再逐段解码，使编码后的分隔符、`..` 与反斜杠都无法绕过校验。
 */
export function parseUpdateSourcePath(rawPath: string): string[] {
  const rawSegments = rawPath.split("/");
  if (rawSegments.length > MAX_SEGMENTS) throw invalidPath(`最多 ${MAX_SEGMENTS} 段`);
  const segments = rawSegments.map(decodeSegment);
  for (const segment of segments) assertValidSegment(segment);
  if (segments.join("/").length > MAX_PATH_LENGTH)
    throw invalidPath(`总长超过 ${MAX_PATH_LENGTH} 个字符`);
  if (segments[0]!.toLowerCase() === ADMIN_RESERVED_SEGMENT) {
    throw invalidPath("admin 目录保留给管理台");
  }
  return segments;
}

/** 内置模型目录发布文件由目录发布流程维护，直接上传或删除会绕过 revision 规则。 */
export function assertNotCatalogManaged(segments: readonly string[]): void {
  if (segments.join("/") === CATALOG_MANAGED_PATH) {
    throw new UpdateSourceError(
      "reserved",
      "该文件由内置模型目录发布流程管理，请使用「模型目录」页面（或 catalog 命令）发布与取消发布",
    );
  }
}

export function isCatalogManagedPath(relativePath: string): boolean {
  return relativePath === CATALOG_MANAGED_PATH;
}
