import { getCapturedTCodeAgentTelemetryEnv, TCODE_TELEMETRY_ENABLED } from "@tcode/shared";
import {
  prepareModelTelemetryEnv,
  shutdownPreparedModelTelemetry,
  type PrepareModelTelemetryOptions,
} from "@tcode/telemetry";

/**
 * 官方 CLI 异步入口在创建同步 App 之前调用；只把准备出的 device MID 放回业务 env，
 * OTLP Header 等私密配置仍保留在进程内捕获区，不进入 Tool/MCP 子进程环境。
 * 遥测总开关关闭时直接返回原 env，不读取任何 OTLP 配置，也不会创建 Telemetry Owner。
 */
export async function prepareTCodeTelemetryEnv(
  env: NodeJS.ProcessEnv = process.env,
  options: PrepareModelTelemetryOptions = {},
): Promise<NodeJS.ProcessEnv> {
  if (!TCODE_TELEMETRY_ENABLED) return env;
  const prepared = await prepareModelTelemetryEnv(
    {
      ...getCapturedTCodeAgentTelemetryEnv(),
      ...env,
    },
    {
      ...options,
      productVersion: options.productVersion ?? env.TCODE_APP_VERSION,
    },
  );
  const deviceMid = prepared.TCODE_TELEMETRY_DEVICE_MID;
  return deviceMid ? { ...env, TCODE_TELEMETRY_DEVICE_MID: deviceMid } : env;
}

/**
 * 与 prepareTCodeTelemetryEnv 对称地关闭当前进程持有的 Telemetry Owner。
 * 单个 App/Session 只允许 flush；只有最外层可执行入口可以调用本函数。
 */
export async function shutdownTCodeTelemetry(): Promise<void> {
  await shutdownPreparedModelTelemetry();
}
