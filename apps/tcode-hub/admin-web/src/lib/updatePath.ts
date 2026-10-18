/**
 * 更新源文件路径的前端预检，规则与服务端 `parseUpdateSourcePath` 一致：
 * 最多 8 段、总长 512、单段 200，只允许字母数字与 `._+@() -`，
 * 段首段尾不得是 `.` 或空格，首段不得是保留的 `admin`。
 * 前端预检只用于即时提示，最终裁决仍在服务端。
 */
const UPDATE_PATH_MAX_SEGMENTS = 8;
const UPDATE_PATH_MAX_LENGTH = 512;
const UPDATE_PATH_MAX_SEGMENT_LENGTH = 200;

const SEGMENT_PATTERN = /^[A-Za-z0-9._+@() -]+$/;

type UpdatePathIssue =
  | "empty"
  | "segments"
  | "segmentLength"
  | "characters"
  | "edge"
  | "totalLength"
  | "reserved";

const ISSUE_MESSAGES: Readonly<Record<UpdatePathIssue, string>> = {
  empty: "路径不能为空，且不能含空段",
  segments: "路径最多 8 段",
  segmentLength: "单段不能超过 200 个字符",
  characters: "只允许英文字母、数字与 . _ + @ ( ) - 及空格",
  edge: "每一段都不能以点或空格开头或结尾",
  totalLength: "路径总长不能超过 512 个字符",
  reserved: "admin 目录保留给管理台",
};

/** 路径预检问题对应的中文提示。 */
export function describeUpdatePathIssue(issue: UpdatePathIssue): string {
  return ISSUE_MESSAGES[issue];
}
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
