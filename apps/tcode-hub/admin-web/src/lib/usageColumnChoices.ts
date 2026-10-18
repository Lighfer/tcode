/** 使用统计汇总表里可由用户选择是否显示的列；汇总维度列与八个可排序指标列始终显示。 */
export const USAGE_OPTIONAL_COLUMNS = [
  { key: "successCount", label: "成功" },
  { key: "cancelledCount", label: "取消" },
  { key: "cache", label: "缓存读 / 写" },
  { key: "reasoningTokens", label: "推理 Token" },
  { key: "retryCount", label: "重试" },
] as const;

export type UsageOptionalColumn = (typeof USAGE_OPTIONAL_COLUMNS)[number]["key"];

export const USAGE_COLUMNS_STORAGE_KEY = "tcode-hub-admin:usage-columns:v1";

/** 默认只显示成功数，其余诊断类列按需打开，使默认列宽在 1440px 下无需横向滚动。 */
export const DEFAULT_USAGE_OPTIONAL_COLUMNS: readonly UsageOptionalColumn[] = ["successCount"];

/** 把本地保存或勾选得到的内容收敛为合法的列选择：丢弃未知列与重复项并按表格列的固有顺序排列；不是数组时返回 null。 */
export function sanitizeUsageColumns(value: unknown): UsageOptionalColumn[] | null {
  if (!Array.isArray(value)) return null;
  return USAGE_OPTIONAL_COLUMNS.map((column) => column.key).filter((key) => value.includes(key));
}
