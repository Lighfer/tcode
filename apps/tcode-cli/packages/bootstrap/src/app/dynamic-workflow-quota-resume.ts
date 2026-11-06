import type { AgentRuntime } from "@tcode/core";
import type { TraceContext } from "@tcode/contracts";
import type { createDynamicWorkflowRunService } from "./dynamic-workflow-run-service.js";
// 配额恢复只从既有journal读取停止事实；定时器仅唤醒并重新核对，App关闭撤销唤醒。
import type {
  DynamicWorkflowRunResumeErrorReason,
  DynamicWorkflowRunResumeResult,
  Logger,
} from "@tcode/contracts";
import type { JournalStorePort, RunRecord } from "@tcode/dynamic-workflow";
import type { DwfRunSessionListItem } from "@tcode/adapters/storage";
import { defaultSchedule } from "./workflow-driver-helpers.js";

/** 重置时刻之后再等一分钟：服务端窗口按秒取整，各端时钟也有偏差，早到只会再撞一次额度。 */
export const WORKFLOW_QUOTA_RESUME_MARGIN_MS = 60_000;
/** setTimeout 的上限（约 24.8 天）。月度额度可能更远：到这个上限先醒一次，重新读行再排。 */
const MAX_TIMER_DELAY_MS = 2_147_483_647;
/** 冷启动扫描的条数上界：与会话 run 列表的上限同量级，只看最近的。 */
const COLD_START_SCAN_LIMIT = 64;
/** 同一个 run 两次自动续跑之间的最短间隔（第二次起），逐次翻倍到 {@link WORKFLOW_QUOTA_RESUME_MAX_SPACING_MS}。 */
export const WORKFLOW_QUOTA_RESUME_MIN_SPACING_MS = 10 * 60_000;
/** 间隔的上限：小于最短的真实额度窗口（5 小时），正常的续跑永远不会被它推迟。 */
export const WORKFLOW_QUOTA_RESUME_MAX_SPACING_MS = 60 * 60_000;
/** 瞬态拒绝后的补做次数上界；间隔一个 {@link WORKFLOW_QUOTA_RESUME_MARGIN_MS}。 */
export const WORKFLOW_QUOTA_RESUME_RETRY_LIMIT = 2;
/** 会过去的拒绝：同 runId 正在本进程飞行（例如用户同一时刻点了恢复）。其余拒绝都是 run 本身续不了。 */
const TRANSIENT_RESUME_REFUSALS: ReadonlySet<DynamicWorkflowRunResumeErrorReason> = new Set([
  "already_running",
]);
/** 日志里错误文本的上界：存储层的异常文本可能带整段 SQL 或路径。 */
const LOG_ERROR_MESSAGE_MAX_CHARS = 500;

export interface WorkflowQuotaAutoResumeDeps {
  journal: Pick<JournalStorePort, "getRun"> & {
    listRunsByParentSession?: (parentSessionId: string, limit: number) => DwfRunSessionListItem[];
  };
  parentSessionId: string;
  subscribeRunSettled: (listener: (notice: { runId: string }) => void) => () => void;
  /** 续跑一个 run 并重臂追踪（create-app 注入）。 */
  resume: (runId: string) => Promise<DynamicWorkflowRunResumeResult>;
  /** 测试注入；缺省是真时钟与 unref 的 setTimeout。 */
  clock?: { now(): number; schedule(callback: () => void, delayMs: number): () => void };
  logger?: Logger;
}

export interface WorkflowQuotaAutoResume {
  /** App 关闭时调用：退订结算、取消全部定时器。幂等。 */
  dispose(): void;
}

/**
 * 这一行若是「额度停止且带重置时刻」，返回应当续跑的时刻；否则 undefined。纯函数，到点复核与
 * 排定共用它，判据只有一处。
 */
export function quotaResumeAt(
  row: Pick<RunRecord, "status" | "stopReason" | "failure"> | undefined,
): number | undefined {
  if (row?.status !== "stopped" || row.stopReason !== "provider") return undefined;
  const stop = row.failure?.providerStop;
  if (stop?.kind !== "quota" || typeof stop.resetAt !== "number") return undefined;
  return stop.resetAt + WORKFLOW_QUOTA_RESUME_MARGIN_MS;
}

export function startWorkflowQuotaAutoResume(
  deps: WorkflowQuotaAutoResumeDeps,
): WorkflowQuotaAutoResume {
  const clock = deps.clock ?? { now: () => Date.now(), schedule: defaultSchedule };
  const timers = new Map<string, () => void>();
  /** 本进程里每个 run 最近一次自动续跑所依据的时刻：不前进就不再续跑。 */
  const lastResumedAt = new Map<string, number>();
  /** 本进程里每个 run 最近一次自动续跑的开始时刻与累计次数：算下一次的最早时刻。 */
  const resumeStarts = new Map<string, { at: number; count: number }>();
  let disposed = false;

  const logContext = (runId: string) => ({
    module: "bootstrap.app",
    parentSessionId: deps.parentSessionId,
    runId,
  });

  /** 读一行；读失败记日志并当作「没有可续的行」，异常不出本模块。 */
  const readRow = (runId: string): RunRecord | undefined => {
    try {
      return deps.journal.getRun(runId);
    } catch (error) {
      deps.logger?.warn?.("工作流配额恢复未能读取运行记录", {
        ...logContext(runId),
        errorMessage: clippedErrorMessage(error),
        event: "dynamic_workflow.quota_resume.read_failed",
      });
      return undefined;
    }
  };

  const arm = (runId: string, resumeAt: number): void => {
    const previous = lastResumedAt.get(runId);
    if (previous !== undefined && resumeAt <= previous) {
      deps.logger?.warn?.("工作流配额重置时刻未前进，跳过自动恢复", {
        ...logContext(runId),
        event: "dynamic_workflow.quota_resume.not_advancing",
        previousResumeAt: previous,
        resumeAt,
      });
      // 一并撤掉还挂着的补做：resume 报错其实已经跑起来、又停在同一窗口时，补做会再撞一次额度。
      timers.get(runId)?.();
      timers.delete(runId);
      return;
    }
    timers.get(runId)?.();
    const startAt = Math.max(resumeAt, earliestNextStart(runId));
    const delayMs = Math.min(Math.max(0, startAt - clock.now()), MAX_TIMER_DELAY_MS);
    timers.set(
      runId,
      clock.schedule(() => fire(runId, resumeAt, WORKFLOW_QUOTA_RESUME_RETRY_LIMIT), delayMs),
    );
    deps.logger?.info?.("已安排工作流配额恢复检查", {
      ...logContext(runId),
      event: "dynamic_workflow.quota_resume.scheduled",
      resumeAt,
      ...(startAt === resumeAt ? {} : { spacedUntil: startAt }),
    });
  };

  /** 下一次自动续跑最早可以开始的时刻；本进程里没续跑过时不设限。 */
  const earliestNextStart = (runId: string): number => {
    const previous = resumeStarts.get(runId);
    if (previous === undefined) return Number.NEGATIVE_INFINITY;
    const spacing = Math.min(
      WORKFLOW_QUOTA_RESUME_MIN_SPACING_MS * 2 ** (previous.count - 1),
      WORKFLOW_QUOTA_RESUME_MAX_SPACING_MS,
    );
    return previous.at + spacing;
  };

  /** 瞬态失败后隔一个余量补做；不经 arm，因为 lastResumedAt 已记下这个时刻，arm 会当成「不前进」。 */
  const retryLater = (runId: string, resumeAt: number, retriesLeft: number): void => {
    if (disposed) return;
    // 期间结算回调已按新的行排上了定时器：以它为准。
    if (timers.has(runId)) return;
    if (retriesLeft <= 0) {
      deps.logger?.warn?.("工作流配额恢复已达到补做上限", {
        ...logContext(runId),
        event: "dynamic_workflow.quota_resume.gave_up",
        resumeAt,
      });
      return;
    }
    timers.set(
      runId,
      clock.schedule(() => fire(runId, resumeAt, retriesLeft - 1), WORKFLOW_QUOTA_RESUME_MARGIN_MS),
    );
    deps.logger?.info?.("已安排工作流配额恢复补做", {
      ...logContext(runId),
      event: "dynamic_workflow.quota_resume.retry_scheduled",
      resumeAt,
      retriesLeft,
    });
  };

  const fire = (runId: string, expectedAt: number, retriesLeft: number): void => {
    timers.delete(runId);
    if (disposed) return;
    const resumeAt = quotaResumeAt(readRow(runId));
    if (resumeAt === undefined) return; // 行已不是额度停止：被手动续跑、替换或停在别处。
    if (resumeAt !== expectedAt || resumeAt > clock.now()) {
      // 行换了一个重置时刻，或只是在定时器上限处醒来：按行重新排。
      arm(runId, resumeAt);
      return;
    }
    lastResumedAt.set(runId, resumeAt);
    resumeStarts.set(runId, {
      at: clock.now(),
      count: (resumeStarts.get(runId)?.count ?? 0) + 1,
    });
    deps.logger?.info?.("配额重置后开始自动恢复工作流", {
      ...logContext(runId),
      event: "dynamic_workflow.quota_resume.started",
      resumeAt,
    });
    // 包一层 Promise：注入的 resume 即使同步抛错，也走下面的失败分支，不从定时器回调里逃出去。
    void Promise.resolve()
      .then(() => deps.resume(runId))
      .then(
        (result) => {
          if (result.ok) return;
          deps.logger?.warn?.("工作流配额自动恢复被拒绝", {
            ...logContext(runId),
            event: "dynamic_workflow.quota_resume.refused",
            reason: result.reason,
          });
          if (TRANSIENT_RESUME_REFUSALS.has(result.reason)) {
            retryLater(runId, resumeAt, retriesLeft);
          }
        },
        (error: unknown) => {
          deps.logger?.warn?.("工作流配额自动恢复失败", {
            ...logContext(runId),
            errorMessage: clippedErrorMessage(error),
            event: "dynamic_workflow.quota_resume.failed",
          });
          retryLater(runId, resumeAt, retriesLeft);
        },
      );
  };

  const consider = (runId: string, row: Parameters<typeof quotaResumeAt>[0]): void => {
    const resumeAt = quotaResumeAt(row);
    if (resumeAt !== undefined) arm(runId, resumeAt);
  };

  const unsubscribe = deps.subscribeRunSettled(({ runId }) => {
    if (disposed) return;
    consider(runId, readRow(runId));
  });

  // 冷启动扫描：本会话最近的 run 里额度停止的，到点的立即续跑（定时器 0 延迟），未到点的排上。
  if (deps.journal.listRunsByParentSession !== undefined) {
    try {
      for (const row of deps.journal.listRunsByParentSession(
        deps.parentSessionId,
        COLD_START_SCAN_LIMIT,
      )) {
        consider(row.runId, row);
      }
    } catch (error) {
      // 自愈动作不拖垮构造：查不出来就只是不补做，run 仍可手动续跑。
      deps.logger?.warn?.("工作流配额恢复扫描失败", {
        errorMessage: clippedErrorMessage(error),
        event: "dynamic_workflow.quota_resume.scan_failed",
        module: "bootstrap.app",
      });
    }
  }

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      for (const cancel of timers.values()) cancel();
      timers.clear();
    },
  };
}

function clippedErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > LOG_ERROR_MESSAGE_MAX_CHARS
    ? `${message.slice(0, LOG_ERROR_MESSAGE_MAX_CHARS)}…`
    : message;
}

/** App装配复用现有执行边界与Runtime追踪；计时器仍由原quota owner管理。 */
export function startAppWorkflowQuotaAutoResume(input: {
  journal?: WorkflowQuotaAutoResumeDeps["journal"];
  runPort?: Pick<
    ReturnType<typeof createDynamicWorkflowRunService>,
    "resume" | "subscribeRunSettled"
  >;
  logger?: Logger;
  sessionId: string;
  traceContext: TraceContext;
  prepare(): Promise<void>;
  getRuntime(): Pick<AgentRuntime, "trackResumedDynamicWorkflowRun">;
}): WorkflowQuotaAutoResume | undefined {
  const { runPort, journal } = input;
  if (!journal || !runPort?.resume) return undefined;
  return startWorkflowQuotaAutoResume({
    journal,
    logger: input.logger,
    parentSessionId: input.sessionId,
    subscribeRunSettled: (listener) => runPort.subscribeRunSettled(listener),
    resume: async (runId) => {
      await input.prepare();
      const result = await runPort.resume!(runId);
      if (result.ok)
        await input.getRuntime().trackResumedDynamicWorkflowRun({
          runId: result.runId,
          ...(result.toolCallId === undefined ? {} : { toolCallId: result.toolCallId }),
          traceContext: input.traceContext,
        });
      return result;
    },
  });
}
