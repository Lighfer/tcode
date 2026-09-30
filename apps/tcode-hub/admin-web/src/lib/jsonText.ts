/** 客户端配置键的格式，与 Hub 的校验一致：字母开头，其后为字母、数字与 `_.-`，总长不超过 128。 */
const CONFIG_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,127}$/;

export function isValidConfigKey(key: string): boolean {
  return CONFIG_KEY_PATTERN.test(key);
}

type JsonParseResult = { ok: true; value: unknown } | { ok: false };

export function parseJson(text: string): JsonParseResult {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 场景文件是场景数组，或形如 `{"data": [...]}` 的接口响应；形状不符时返回 null。 */
export function countScenes(parsed: unknown): number | null {
  if (Array.isArray(parsed)) return parsed.length;
  if (isRecord(parsed) && Array.isArray(parsed.data)) return parsed.data.length;
  return null;
}

/** 列表里的紧凑预览：JSON 序列化后的单行文本，`undefined` 显示为空。 */
export function compactJson(value: unknown): string {
  return value === undefined ? "" : JSON.stringify(value);
}

export function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "";
}
