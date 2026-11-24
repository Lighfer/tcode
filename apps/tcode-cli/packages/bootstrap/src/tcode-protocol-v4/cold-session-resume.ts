// 冷恢复协调器：订阅落在「不在内存注册表、但可能已持久化」的会话时
// （CLI 重启后打开历史会话），经宿主钩子把 record 拉起来，再回到既有
// gateway READY hydration 路径。从 v4-gateway 拆出（单一职责 + max-lines）。
//
// 语义要点：
// - 物理实例由Server的生命周期owner串行；完整READY水位由Gateway负责；
// - 错误分型（项目规范：不靠错误文本分流）：
//   fault.subscribe.sessionNotFound（store 里也没有 / 宿主不支持恢复）
//   vs fault.subscribe.resumeFailed（恢复中途失败，保留原始 cause）。
//   message 附带 reasonCode——renderer 订阅错误块直显 lastError，无需 UI 改动即透出。

import type { MessageWithParts, SessionEvent } from "@tcode/contracts";
import type { TCodeWorkspaceRef } from "@tcode/shared";

export type ColdSessionResumeOutcome =
  | { status: "resumed"; persistedMessages?: MessageWithParts[] }
  | { status: "notFound" };

/** 协调器需要的宿主能力窄面（与 V4GatewayHost 同形，避免循环 import）。 */
export interface ColdSessionResumeHost {
  resumePersistedSession?(
    sessionId: string,
    resumeThoughtLevel?: string,
    workspace?: TCodeWorkspaceRef,
    additionalDirectories?: string[],
    retryInitialization?: boolean,
  ): Promise<ColdSessionResumeOutcome>;
  onDebug?(message: string): void;
  onError?(scope: string, error: unknown, context?: Record<string, unknown>): void;
}

/** 订阅不可用会话的结构化错误（reasonCode 见文件头）。 */
export class V4SubscribeSessionUnavailableError extends Error {
  constructor(
    readonly sessionId: string,
    readonly reasonCode: "fault.subscribe.sessionNotFound" | "fault.subscribe.resumeFailed",
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`${detail} (${reasonCode})`, options);
    this.name = "V4SubscribeSessionUnavailableError";
  }
}

export class ColdSessionResumeCoordinator {
  constructor(private readonly host: ColdSessionResumeHost) {}

  ensureResumed(
    sessionId: string,
    resumeThoughtLevel?: string,
    workspace?: TCodeWorkspaceRef,
    additionalDirectories?: string[],
    retryInitialization?: boolean,
  ): Promise<MessageWithParts[] | undefined> {
    // physical创建/关闭由Server同一controller串行；这里不再保存第二份activation Map。
    return this.resume(
      sessionId,
      resumeThoughtLevel,
      workspace,
      additionalDirectories,
      retryInitialization,
    );
  }

  private async resume(
    sessionId: string,
    resumeThoughtLevel?: string,
    workspace?: TCodeWorkspaceRef,
    additionalDirectories?: string[],
    retryInitialization?: boolean,
  ): Promise<MessageWithParts[] | undefined> {
    const resume = this.host.resumePersistedSession;
    if (!resume) {
      throw new V4SubscribeSessionUnavailableError(
        sessionId,
        "fault.subscribe.sessionNotFound",
        `Session is not active: ${sessionId}`,
      );
    }
    let outcome: ColdSessionResumeOutcome;
    try {
      outcome = await resume.call(
        this.host,
        sessionId,
        resumeThoughtLevel,
        workspace,
        additionalDirectories,
        retryInitialization,
      );
    } catch (error) {
      this.host.onError?.("v4.subscribe.resume", error, {
        phase: "resumePersistedSession",
        sessionId,
      });
      throw new V4SubscribeSessionUnavailableError(
        sessionId,
        "fault.subscribe.resumeFailed",
        `Failed to resume persisted session ${sessionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      );
    }
    if (outcome.status === "notFound") {
      throw new V4SubscribeSessionUnavailableError(
        sessionId,
        "fault.subscribe.sessionNotFound",
        `Session is not active and not persisted: ${sessionId}`,
      );
    }
    // 保留 onDebug 完成事实供重启后重新订阅诊断。
    this.host.onDebug?.(`cold resume completed session=${sessionId}`);
    return outcome.persistedMessages;
  }
}

/** 延迟到微任务再恢复，确保 Gateway 先登记完整 READY Promise，避免同步 activation 越过水位。 */
export function createColdSessionReadyOperation<T>(
  coordinator: ColdSessionResumeCoordinator,
  params: Parameters<ColdSessionResumeCoordinator["ensureResumed"]>,
  hydrate: (messages: MessageWithParts[] | undefined) => Promise<T>,
  flights?: Map<string, Promise<T>>,
): Promise<T> {
  const sessionId = params[0];
  const existing = flights?.get(sessionId);
  if (existing) return existing;
  const operation = Promise.resolve().then(async () =>
    hydrate(await coordinator.ensureResumed(...params)),
  );
  flights?.set(sessionId, operation);
  // 成功和失败释放同一条记录；避免 finally 产生无人消费的拒绝 Promise。
  const clear = () => {
    if (flights?.get(sessionId) === operation) flights.delete(sessionId);
  };
  void operation.then(clear, clear);
  return operation;
}

/** 合并 hydration 前 raw tail 与 await 窗口事件并按 sequenceNumber 升序去重，从持久边界连续重放。 */
export function collectHydrationReplayEvents(
  previousRecentEvents: Iterable<SessionEvent> | undefined,
  bufferedEvents: readonly SessionEvent[],
  sourceEventSeq: number,
): SessionEvent[] {
  const replayByEventId = new Map<string, SessionEvent>();
  for (const rawEvent of previousRecentEvents ?? []) {
    if (rawEvent.sequenceNumber <= 0 || rawEvent.sequenceNumber > sourceEventSeq) {
      replayByEventId.set(String(rawEvent.id), rawEvent);
    }
  }
  for (const rawEvent of bufferedEvents) {
    if (rawEvent.sequenceNumber <= 0 || rawEvent.sequenceNumber > sourceEventSeq) {
      replayByEventId.set(String(rawEvent.id), rawEvent);
    }
  }
  return Array.from(replayByEventId.values()).sort((left, right) => {
    if (left.sequenceNumber > 0 && right.sequenceNumber > 0) {
      return left.sequenceNumber - right.sequenceNumber;
    }
    if (left.sequenceNumber > 0) return -1;
    if (right.sequenceNumber > 0) return 1;
    return 0;
  });
}
