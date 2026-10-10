const reservedKeys = new Set(["__proto__", "prototype", "constructor"]);
/** 导入结构校验不修改原值，拒绝原型保留键、非有限数字和过深嵌套。 */
export function assertStructuredValue(value: unknown, depth = 0): void {
  if (depth > 20) throw new Error("文件的嵌套层级过深。");
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("文件中包含无效数字。");
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  )
    return;
  if (Array.isArray(value)) {
    for (const item of value) assertStructuredValue(item, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (!key.trim() || key.length > 256 || reservedKeys.has(key))
        throw new Error("文件中包含无效或保留字段名。");
      assertStructuredValue(item, depth + 1);
    }
    return;
  }
  throw new Error("文件中包含无效的值。");
}
