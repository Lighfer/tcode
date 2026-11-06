import type { Logger, SessionId } from "@tcode/contracts";
import type { StartupTimer } from "../startup-logging.js";
import { closeNamedResources } from "./session-resource-close.js";

type CloseResource = () => Promise<void> | void;

/** 启动失败保留的自有资源句柄；不代表已创建的业务会话，也不发布退役事件。 */
export interface StartupCleanupHandle {
  readonly kind: "startup-cleanup";
  readonly sessionId: SessionId;
  close(): Promise<void>;
}

/** 创建期间局部登记资源，失败后按工作、依赖、存储顺序释放；成功项不会重复关闭。 */
export function createStartupResourceCleanup(sessionId: SessionId, logger: Logger) {
  const owners: Array<[string, CloseResource]> = [];
  const resources: Array<[string, CloseResource]> = [];
  const completed = new Set<string>();
  let closeStore: CloseResource | undefined;
  let closing: Promise<void> | undefined;
  const handle: StartupCleanupHandle = {
    kind: "startup-cleanup",
    sessionId,
    close() {
      closing ??= Promise.resolve()
        .then(async () => {
          for (const stage of [owners, resources]) {
            const results = await closeNamedResources(stage, logger, completed);
            const errors = results.flatMap((result) =>
              result.status === "rejected" ? [result.reason] : [],
            );
            if (errors.length)
              throw new AggregateError(
                errors,
                `启动资源尚未释放，保留依赖资源：${errors.map((error) => (error instanceof Error ? error.message : String(error))).join("；")}`,
              );
          }
          if (closeStore && !completed.has("session_store")) {
            await closeStore();
            completed.add("session_store");
          }
        })
        .catch((error) => {
          closing = undefined;
          throw error;
        });
      return closing;
    },
  };
  return {
    handle,
    /** 等待清理再抛原启动异常；移交失败只作次级诊断，不覆盖主因。 */
    async fail(
      primary: unknown,
      timer: StartupTimer,
      workingDirectory: string,
      onFailed?: (handle: StartupCleanupHandle) => void,
    ): Promise<never> {
      try {
        await handle.close();
      } catch (cleanupError) {
        logger.warn("启动失败后的资源清理未完成", {
          event: "bootstrap.app.startup.cleanup_failed",
          error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        });
        try {
          onFailed?.(handle);
        } catch (handoffError) {
          logger.warn("启动清理句柄移交失败", {
            event: "bootstrap.app.startup.cleanup_handoff_failed",
            error: handoffError instanceof Error ? handoffError.message : String(handoffError),
          });
        }
      }
      timer.fail("TCode app startup failed", primary, {
        context: { sessionId, workingDirectory },
        event: "bootstrap.app.startup.failed",
        stage: "total",
      });
      throw primary;
    },
    owner(name: string, close: CloseResource) {
      owners.push([name, close]);
    },
    resource(name: string, close: CloseResource) {
      resources.push([name, close]);
    },
    store(close: CloseResource) {
      closeStore = close;
    },
  };
}
