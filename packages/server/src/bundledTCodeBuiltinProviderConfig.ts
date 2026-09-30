import { materializeTCodeBuiltinProviderConfig } from "@tcode/services/node";

declare const __TCODE_BUILTIN_PROVIDER_CONFIG_JSON__: string | undefined;

interface MaterializeBundledTCodeBuiltinProviderConfigOptions {
  readonly environmentConfigRoot: string;
  readonly content: string;
}

/** 返回构建时嵌入远端 Server 的 TCode Built-in Provider Config。 */
export function readBundledTCodeBuiltinProviderConfig(): string {
  if (typeof __TCODE_BUILTIN_PROVIDER_CONFIG_JSON__ !== "string") {
    throw new Error("当前构建未嵌入 TCode Built-in Provider Config");
  }
  return __TCODE_BUILTIN_PROVIDER_CONFIG_JSON__;
}

/**
 * 将 TCode Built-in Config 原子物化到所属环境的固定资源副本。
 * 升级前退出旧进程；不保留按内容 hash 增长的历史文件。
 */
export async function materializeBundledTCodeBuiltinProviderConfig(
  options: MaterializeBundledTCodeBuiltinProviderConfigOptions,
): Promise<string> {
  return materializeTCodeBuiltinProviderConfig(options);
}
