import { traceContextToLogContext, type TraceContext } from "@tcode/contracts";
import { cleanupProtocolRuntime } from "./runtime-cleanup.js";
/** 清理单独失败时传播；存在启动主异常时只记录次异常，不覆盖主分类或打印成功。 */
export async function reportProtocolRuntimeCleanup(
  options: Parameters<typeof cleanupProtocolRuntime>[0] & {
    hasPrimaryFailure: boolean;
    traceContext: TraceContext;
  },
): Promise<void> {
  const { hasPrimaryFailure, traceContext, logger } = options;
  try {
    await cleanupProtocolRuntime(options);
  } catch (error) {
    if (!hasPrimaryFailure) throw error;
    logger.warn("主错误之后的协议进程清理也失败", {
      event: "tcode_protocol.shutdown.secondary_failure",
      errorType: error instanceof Error ? error.name : typeof error,
      module: "bootstrap.tcode_protocol",
    });
  }
  if (!hasPrimaryFailure)
    logger.info("TCode Protocol agent shutdown completed", {
      ...traceContextToLogContext(traceContext),
      event: "tcode_protocol.shutdown.completed",
      module: "bootstrap.tcode_protocol",
      status: "completed",
    });
}
