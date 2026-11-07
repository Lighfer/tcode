/** 单个参数在确认卡片里最多展示的字符数；补丁、脚本之类的长文本超出后截断。 */
export const PERMISSION_INPUT_FIELD_MAX_CHARS = 4000;

interface PermissionInputField {
  /** 参数名；入参本身是字符串时为空串，界面不显示名称。 */
  readonly key: string;
  readonly value: string;
  /** 值含换行时按原样分行展示（如补丁正文），否则单行展示。 */
  readonly multiline: boolean;
  /** 被截断时的原始字符数，用于提示用户内容未完整展示。 */
  readonly truncatedFrom?: number;
}

function toDisplayValue(value: unknown): string {
  if (typeof value === "string") return value;

  // 数字、布尔、对象和数组按紧凑 JSON 展示；无法序列化的值退回 String，避免确认卡片因此渲染失败。
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function toField(key: string, value: unknown): PermissionInputField {
  const text = toDisplayValue(value);
  const truncated = text.length > PERMISSION_INPUT_FIELD_MAX_CHARS;
  const shown = truncated ? text.slice(0, PERMISSION_INPUT_FIELD_MAX_CHARS) : text;

  return {
    key,
    value: shown,
    multiline: shown.includes("\n"),
    ...(truncated ? { truncatedFrom: text.length } : {}),
  };
}

/**
 * 把工具入参整理成确认卡片可读的“参数名 + 值”列表。
 * 没有专用展示的工具（ApplyPatch、CronCreate 等）以前直接显示整个内部对象的 JSON，
 * 夹带 toolId、kind、status 等调试字段，补丁正文还被转义成一行；这里只展示用户要审批的入参。
 */
export function summarizePermissionInput(input: unknown): PermissionInputField[] {
  if (input === undefined || input === null) return [];

  if (typeof input === "object" && !Array.isArray(input)) {
    return Object.entries(input as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => toField(key, value));
  }

  return [toField("", input)];
}
