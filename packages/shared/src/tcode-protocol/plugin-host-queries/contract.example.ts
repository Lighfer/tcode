/**
 * plugin-host-queries 标准调用示例：App 校验 plugins/readUserOptions 的结果，
 * 或把失败的 data 按稳定码分支（不读错误文本）。
 */
import {
  TCODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES,
  tcodePluginQueryErrorDataSchema,
  tcodePluginsReadUserOptionsResultSchema,
  type TCodePluginsReadUserOptionsResult,
} from "./contract.js";

export function exampleReadUserOptionsResult(raw: unknown): TCodePluginsReadUserOptionsResult {
  return tcodePluginsReadUserOptionsResultSchema.parse(raw);
}

export function exampleIsPluginNotFound(errorData: unknown): boolean {
  const parsed = tcodePluginQueryErrorDataSchema.safeParse(errorData);
  return (
    parsed.success && parsed.data.code === TCODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES.pluginNotFound
  );
}
