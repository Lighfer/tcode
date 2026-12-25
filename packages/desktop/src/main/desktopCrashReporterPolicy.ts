import type { CrashReporterStartOptions } from "electron";

/**
 * 仅本地转储使用的占位上报地址。`.invalid` 是 RFC 6761 保留的顶级域名，不应解析到真实主机；
 * 上传开关 uploadToServer 同时保持关闭，Crashpad 不会上传转储。
 */
const LOCAL_ONLY_CRASH_SUBMIT_URL = "https://tcode.invalid/local-crash-only";

/**
 * ARMS 的启用条件：遥测总开关开启且接入端点非空，与 appARMSBootstrap 保持一致。
 * 启用后由 ARMS 的 crash collector 启动 crashReporter；未启用时 Crashpad 不会启动，
 * 必须由本地 crashReporter 兜底，否则主进程崩溃后没有任何转储可供分析。
 */
export function isRemoteCrashReporterEnabled(
  armsRumEndpoint: string,
  telemetryEnabled: boolean,
): boolean {
  return telemetryEnabled && armsRumEndpoint !== "";
}

/**
 * 返回仅落盘的 crashReporter 启动参数；ARMS 已接管时返回 null，避免重复启动。
 * 转储不上传，不新增任何外联通道。
 */
export function resolveLocalCrashReporterOptions(
  remoteCrashReporterEnabled: boolean,
  productName: string,
): CrashReporterStartOptions | null {
  if (remoteCrashReporterEnabled) {
    return null;
  }

  return {
    companyName: "",
    productName,
    submitURL: LOCAL_ONLY_CRASH_SUBMIT_URL,
    uploadToServer: false,
    compress: true,
  };
}
