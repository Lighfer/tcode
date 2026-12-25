import { TCODE_ARMS_RUM_ENDPOINT, TCODE_TELEMETRY_ENABLED } from "@tcode/shared";
import { logger } from "./logger.js";
import { initializeCrashCapture, type CrashCapturePaths } from "./desktopCrashCapture.js";
import { isRemoteCrashReporterEnabled } from "./desktopCrashReporterPolicy.js";

// 先由 desktopEarlyDataBaseDirBootstrap 注入 dataBaseDir，再配置 crashDumps。
// remoteCrashReporterEnabled 与 ARMS 的启用条件一致：只有遥测总开关开启且端点非空时
// 才由 ARMS 接管 crashReporter；总开关固定关闭或端点为空时由仅落盘的本地实现兜底。
const remoteCrashReporterEnabled = isRemoteCrashReporterEnabled(
  TCODE_ARMS_RUM_ENDPOINT,
  TCODE_TELEMETRY_ENABLED,
);

/**
 * 仅取得单实例锁的主实例初始化崩溃采集。第二实例只负责把参数转交给主实例后退出，
 * 在主实例运行期间启动 Crashpad 会触发原生崩溃（退出码 0xFFFF7003），
 * 因此必须在单实例判定之后再启动 crashReporter。
 */
export function initializeAppCrashCapture(
  gotSingleInstanceLock: boolean,
): CrashCapturePaths | null {
  if (!gotSingleInstanceLock) return null;
  return initializeCrashCapture(logger, remoteCrashReporterEnabled);
}
