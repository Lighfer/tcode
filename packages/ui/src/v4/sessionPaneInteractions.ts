export interface CompletedTurnRefreshState {
  status: string;
  snapshot?: {
    sessionId?: string;
    logEpoch?: string | number;
    control?: { phase?: string };
  } | null;
}

export interface CompletedTurnRefreshStore {
  getState(): CompletedTurnRefreshState;
  subscribe(listener: () => void): () => void;
}

/**
 * 订阅会话投影，仅在同一 session/logEpoch 从 running 进入 completedSuccess 时立即刷新 Git。
 * 挂载历史、断连或日志换代只更新基线，不触发刷新；返回取消订阅函数。
 */
export function subscribeCompletedTurnGitRefresh(input: {
  store: CompletedTurnRefreshStore;
  sessionId: string;
  readOnly: boolean;
  selectionSideChat: boolean;
  onRefreshGit?: () => void;
  logger?: { debug(message: string, fields?: Record<string, unknown>): void };
  workspacePath: string;
}): () => void {
  if (input.readOnly || input.selectionSideChat || !input.onRefreshGit) {
    return () => {};
  }
  let previous = input.store.getState();
  return input.store.subscribe(() => {
    const next = input.store.getState();
    const completed =
      previous.status === "live" &&
      next.status === "live" &&
      previous.snapshot?.sessionId === input.sessionId &&
      next.snapshot?.sessionId === input.sessionId &&
      previous.snapshot?.logEpoch === next.snapshot?.logEpoch &&
      previous.snapshot?.control?.phase === "running" &&
      next.snapshot?.control?.phase === "completedSuccess";
    previous = next;
    if (completed) {
      input.logger?.debug("[v4-pane] 整轮成功完成，刷新 Git", {
        sessionId: input.sessionId,
        workspacePath: input.workspacePath,
      });
      input.onRefreshGit?.();
    }
  });
}

export interface ForkAssistantAckLike {
  status: string;
  reasonCode?: string;
  result?: { type?: string; sessionId?: string } | null;
}

/**
 * 处理 forkAssistant 的最终结算：仅 accepted/duplicate 且返回 forkAssistant 结果时切到子会话；
 * 拒绝 ACK 与传输异常都给出用户提示，并保证返回的 Promise 不再向外抛出拒绝。
 */
export async function runForkAssistantRequest(input: {
  sessionId: string;
  request: () => Promise<ForkAssistantAckLike>;
  logger?: {
    lifecycle?: { warn(message: string, fields?: Record<string, unknown>): void };
    warn?(message: string, fields?: Record<string, unknown>): void;
  };
  toast: (message: string) => void;
  failureMessage: string;
  onSessionCreated?: (sessionId: string) => void;
}): Promise<void> {
  try {
    const ack = await input.request();
    if (ack.status !== "accepted" && ack.status !== "duplicate") {
      input.logger?.lifecycle?.warn("[v4-pane] fork 被拒绝", {
        sessionId: input.sessionId,
        status: ack.status,
        reasonCode: ack.reasonCode,
      });
      input.toast(input.failureMessage);
      return;
    }
    if (ack.result?.type === "forkAssistant" && ack.result.sessionId) {
      input.onSessionCreated?.(ack.result.sessionId);
    }
  } catch (error) {
    const warn = input.logger?.lifecycle?.warn ?? input.logger?.warn;
    warn?.("[v4-pane] fork 请求失败", { sessionId: input.sessionId, error });
    input.toast(input.failureMessage);
  }
}
