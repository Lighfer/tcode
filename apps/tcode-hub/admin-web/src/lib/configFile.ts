import { isPersonalClientConfigKey, isUnpublishedClientConfigKey } from "../../../src/contract.js";
import { assertStructuredValue } from "./structuredValue.js";
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function exportConfigOverrides(overrides: Record<string, unknown>) {
  return {
    schemaVersion: 1,
    overrides: Object.fromEntries(
      Object.entries(overrides).filter(
        ([key]) => key !== "builtin_provider_config_json" && !isUnpublishedClientConfigKey(key),
      ),
    ),
  };
}
export function readConfigFile(value: unknown): Record<string, unknown> {
  assertStructuredValue(value);
  if (
    !record(value) ||
    value.schemaVersion !== 1 ||
    !record(value.overrides) ||
    Object.keys(value).some((key) => !["schemaVersion", "overrides"].includes(key))
  )
    throw new Error("请选择管理台导出的配置文件。");
  if (Object.hasOwn(value.overrides, "builtin_provider_config_json"))
    throw new Error("此旧配置已停用，不能导入。");
  if (Object.keys(value.overrides).some(isPersonalClientConfigKey))
    throw new Error("个人设置与资源由各自客户端配置，不能导入 Hub。");
  if (Object.keys(value.overrides).some(isUnpublishedClientConfigKey))
    throw new Error("运行跟踪已关闭，不能导入 Hub。");
  return value.overrides;
}
