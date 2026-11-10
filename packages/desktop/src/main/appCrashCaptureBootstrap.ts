import { TCODE_ARMS_RUM_ENDPOINT } from "@tcode/shared";
import { logger } from "./logger.js";
import { initializeCrashCapture, type CrashCapturePaths } from "./desktopCrashCapture.js";
import { isRemoteCrashReporterEnabled } from "./desktopCrashReporterPolicy.js";

// 须在 appARMSBootstrap 之前完成：先由 desktopEarlyDataBaseDirBootstrap 注入 dataBaseDir，再配置 crashDumps。
// remoteCrashReporterEnabled 与 ARMS 的启用条件一致：ARMS 启用时由它接管 crashReporter；
// 默认端点为空，ARMS 不会启动 crashReporter，此时由仅落盘的本地 crashReporter 兜底。
const remoteCrashReporterEnabled = isRemoteCrashReporterEnabled(TCODE_ARMS_RUM_ENDPOINT);

export const crashCapturePaths: CrashCapturePaths = initializeCrashCapture(
  logger,
  remoteCrashReporterEnabled,
);
