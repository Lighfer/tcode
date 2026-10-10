/** 开关只改业务字段，版本及其它原有数据继续由原记录保存。 */
export function buildContextSetting(current: unknown, enabled: boolean): Record<string, unknown> {
  const existing =
    current && typeof current === "object" && !Array.isArray(current)
      ? structuredClone(current as Record<string, unknown>)
      : {};
  return { ...existing, enabled };
}
