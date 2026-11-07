import {
  SESSION_ENTRY_MODEL_SELECTION,
  traceContextToLogContext,
  type Logger,
  type SessionId,
  type SessionStorePort,
  type TraceContext,
} from "@tcode/contracts";
import type { AgentRuntime } from "@tcode/core";

export interface SessionModelSelectionPersistenceDeps {
  logger: Logger;
  runtime: Pick<AgentRuntime, "getSessionModelSelection" | "isSessionPersisted">;
  sessionId: SessionId;
  sessionStore: Pick<SessionStorePort, "saveSessionEntry">;
  traceContext: TraceContext;
}

/**
 * 把当前 Runtime 的模型与思考档位写入会话的稳定选型条目。
 *
 * 草稿会话到首次活动才创建 session 行，此前 `session_entry` 的外键没有可引用的父行，
 * 写入必然失败并在生产日志留下误导性的 warn；草稿阶段只保留 Runtime 内存选型，
 * 首次活动时 Core 的 `persistSession` 会按当前选型一并落盘，不会丢失。
 * 已持久化会话写入失败不能反向伪装成切换失败，只记 warn。
 */
export async function persistSessionModelSelection(
  deps: SessionModelSelectionPersistenceDeps,
): Promise<void> {
  if (!deps.sessionStore.saveSessionEntry) return;

  const selection = deps.runtime.getSessionModelSelection();
  if (!selection) return;
  if (!deps.runtime.isSessionPersisted()) return;

  const timestamp = Date.now();
  try {
    await deps.sessionStore.saveSessionEntry({
      id: `${deps.sessionId}:runtime-model-selection`,
      sessionID: deps.sessionId,
      type: SESSION_ENTRY_MODEL_SELECTION,
      touchSession: false,
      time: { created: timestamp, updated: timestamp },
      // 模型与思考档位是 session-local 原子选型；切换后立即落同一稳定 entry，
      // 不必等下一条消息，也不会在冷恢复时读取 workspace/draft 的全局最新选择。
      // 同时配置补写不代表用户新活动，不能触发 session.time_updated 变成“刚刚”。
      data: {
        modelId: selection.modelId,
        providerId: selection.providerId,
        ...(selection.options ? { options: selection.options } : {}),
      },
    });
  } catch (error) {
    // 选型已经在当前 runtime 生效；持久化失败不能反向伪装成切换失败，但必须留生产日志。
    deps.logger.warn("Session model selection persistence failed", {
      ...traceContextToLogContext(deps.traceContext),
      error: error instanceof Error ? error.message : String(error),
      event: "session.model_selection.persist_failed",
      modelId: selection.modelId,
      module: "bootstrap",
      providerId: selection.providerId,
      status: "failed",
      thoughtLevel: selection.options?.reasoningLevel,
    });
  }
}
