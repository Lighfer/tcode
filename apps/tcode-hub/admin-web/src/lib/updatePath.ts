/**
 * 更新源文件路径的前端预检，规则与服务端 `parseUpdateSourcePath` 一致：
 * 最多 8 段、总长 512、单段 200，只允许字母数字与 `._+@() -`，
 * 段首段尾不得是 `.` 或空格，首段不得是保留的 `admin`，且不能覆盖由目录发布管理的文件。
 * 前端预检只用于即时提示，最终裁决仍在服务端。
 */
const UPDATE_PATH_MAX_SEGMENTS = 8;
const UPDATE_PATH_MAX_LENGTH = 512;
const UPDATE_PATH_MAX_SEGMENT_LENGTH = 200;
export const CATALOG_MANAGED_PATH = "zcode/builtin/release.json";

const SEGMENT_PATTERN = /^[A-Za-z0-9._+@() -]+$/;

type UpdatePathIssue =
  | "empty"
  | "segments"
  | "segmentLength"
  | "characters"
  | "edge"
  | "totalLength"
  | "reserved"
  | "catalogManaged";

export function checkUpdatePath(path: string): UpdatePathIssue | null {
  if (path.length === 0) return "empty";
  if (path.length > UPDATE_PATH_MAX_LENGTH) return "totalLength";
  const segments = path.split("/");
  if (segments.length > UPDATE_PATH_MAX_SEGMENTS) return "segments";
  for (const segment of segments) {
    if (segment.length === 0) return "empty";
    if (segment.length > UPDATE_PATH_MAX_SEGMENT_LENGTH) return "segmentLength";
    if (!SEGMENT_PATTERN.test(segment)) return "characters";
    if (/^[. ]|[. ]$/.test(segment)) return "edge";
  }
  if (segments[0]?.toLowerCase() === "admin") return "reserved";
  if (path === CATALOG_MANAGED_PATH) return "catalogManaged";
  return null;
}

const UPDATE_METADATA_PATTERN = /^(latest|preview)[A-Za-z0-9._-]*\.yml$/;

/** 更新元数据（latest*.yml / preview*.yml）只在更新源根目录下生效。 */
export function isUpdateMetadataPath(path: string): boolean {
  return UPDATE_METADATA_PATTERN.test(path);
}

/** 把相对路径逐段编码，拼成 `/static/...` 形式的接口子路径。 */
export function toStaticApiPath(path: string): string {
  return `/static/${path.split("/").map(encodeURIComponent).join("/")}`;
}
