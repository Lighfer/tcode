import { createChildTraceContext, createQueryId, createTurnId } from "../deps.js";
import type { QueryId, TurnInputIntentMetadata } from "../deps.js";
import type { PromptRuntimeCommand } from "../command-queue.js";
import { createRuntimeCommandId } from "../command-queue.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { enqueueCancellableRuntimeCommand } from "./runtime-command-submit.js";
import { validatePromptImageAttachments } from "./prompt-image-limit.js";
import { bindSessionWorkMode } from "../session-work-mode.js";
import type {
  ActiveTurnStartReservation,
  ExecuteTurnOptions,
  PromptAdmissionOptions,
  PromptAdmissionReceipt,
  TurnResult,
} from "../types.js";

/**
 * 每个 AgentRuntime 自己完成 prompt 的 admission：检查 busy 边界、建立 reservation、
 * 把 command 放进该 runtime 的 FIFO。Bootstrap 不应把这些步骤拆开，否则 reservation
 * 建立前的异步窗口会让同一 session 产生第二条 turn。
 */
export async function admitPrompt(
  this: AgentRuntimeInternal,
  input: string,
  attachments?: Parameters<AgentRuntimeInternal["executeTurn"]>[1],
  options?: PromptAdmissionOptions,
): Promise<PromptAdmissionReceipt> {
  // 准入后只使用自己的快照，调用方后续修改嵌套配置不能影响已接受或排队的输入。
  if (options?.intent) options = { ...options, intent: structuredClone(options.intent) };
  validatePromptImageAttachments.call(
    this,
    attachments,
    options?.intent?.modelSelection,
    options?.modelExecution?.requestDependencies,
  );
  if (options?.requireQueue === true) {
    // 队首编辑冻结期间必须保留为独立排队项，不能在跨层 await 后转为空闲时直接启动越过冻结项。
    return await this.enqueueDeferredInput({
      attachments,
      automationId: options.automationId,
      commandKind: options.commandKind,
      delivery: "queue",
      input,
      inputId: options.inputId,
      intent: admissionIntent(options.intent, "queue"),
      queryId: options.queryId,
      toolDisallowlist: options.toolDisallowlist,
      traceContext: options.traceContext,
    });
  }
  const promotionLeaseOnly =
    options?.requireIdle === true &&
    this.foregroundPromotionLease !== undefined &&
    this.activeForegroundExecution === undefined &&
    this.runtimeCommandDrainActive === false &&
    this.runtimeCommandQueue.hasPending() === false &&
    this.activeTurn === undefined &&
    this.activeTurnStartReservation === undefined;
  const busy = this.hasActiveOrQueuedTurnWork() && !promotionLeaseOnly;
  if (busy) {
    if (options?.requireIdle === true || options?.modelExecution !== undefined) {
      return {
        activeTurnId: this.activeTurn?.turnId,
        kind: "rejected",
        reason: this.activeTurn ? "turn_not_steerable" : "no_active_turn",
      };
    }

    const activeTurn = this.activeTurn;
    bindSessionWorkMode(this, options?.intent);
    const activeKind = activeTurn?.kind ?? this.activeTurnStartReservation?.kind;
    const guideFallback =
      options?.queueDelivery !== "guide"
        ? undefined
        : attachments?.length
          ? "guide.attachmentsUnsupported"
          : activeKind === "compact"
            ? "guide.compacting"
            : activeKind === "rewind"
              ? "guide.noToolBoundary"
              : !activeTurn && !this.activeTurnStartReservation
                ? "guide.noToolBoundary"
                : undefined;
    // 显式 guide 不能绕过附件或维护工作门禁；保留请求意图并记录实际转投原因。
    if (guideFallback) {
      options = {
        ...options,
        queueDelivery: "queue",
        ...(options?.intent
          ? {
              intent: {
                ...options.intent,
                fallbackReasonCode: guideFallback,
                admittedDelivery: "queue",
              },
            }
          : {}),
      };
    }
    const canSteer =
      attachments === undefined &&
      activeTurn?.steerable === true &&
      (options?.queueDelivery === "guide" ||
        options?.delivery === "auto" ||
        options?.delivery === "steer_active_turn") &&
      options?.queueDelivery !== "queue";
    if (canSteer) {
      const delivery = options?.queueDelivery === "guide" ? "guide" : undefined;
      return await this.steerTurn({
        commandKind: options?.commandKind,
        delivery,
        expectedTurnId: options?.expectedTurnId,
        input,
        inputPresentation:
          options?.inputPresentation ?? (!options?.inputSource ? "user_steer" : undefined),
        inputId: options?.inputId,
        intent: admissionIntent(options?.intent, delivery ?? "queue"),
        queryId: options?.queryId,
        toolDisallowlist: options?.toolDisallowlist,
        automationId: options?.automationId,
        traceContext: options?.traceContext,
      });
    }

    const delivery =
      options?.queueDelivery === "guide" && attachments === undefined ? "guide" : "queue";
    return await this.enqueueDeferredInput({
      attachments,
      commandKind: options?.commandKind,
      delivery,
      input,
      inputPresentation:
        options?.inputPresentation ?? (!options?.inputSource ? "user_steer" : undefined),
      inputId: options?.inputId,
      intent: admissionIntent(options?.intent, delivery),
      queryId: options?.queryId,
      toolDisallowlist: options?.toolDisallowlist,
      automationId: options?.automationId,
      traceContext: options?.traceContext,
    });
  }

  bindSessionWorkMode(this, options?.intent);
  if (options?.intent)
    options = { ...options, intent: { ...options.intent, admittedDelivery: "startNow" } };
  const queryId = options?.queryId ?? (options?.inputId as QueryId | undefined) ?? createQueryId();
  const turnId = createTurnId();
  const turnTraceContext = createChildTraceContext(options?.traceContext ?? this.rootTraceContext, {
    queryId,
    sessionId: this.sessionId,
    turnId,
    attributes: { turnNumber: this.turnNumber },
  });
  const reservation: ActiveTurnStartReservation = {
    kind: "regular",
    traceContext: turnTraceContext,
    turnId,
  };
  this.reserveTurnStart(turnId, turnTraceContext, "regular");

  const executeOptions = options as ExecuteTurnOptions | undefined;
  const completion = enqueueCancellableRuntimeCommand<TurnResult, PromptRuntimeCommand>(this, {
    abortSignal: options?.abortSignal,
    onCommandCancelled: () => this.releaseTurnStart(turnId),
    createCommand: ({ reject, resolve }) => ({
      attachments,
      createdAt: new Date(),
      id: createRuntimeCommandId(),
      input,
      mode: "prompt",
      options: {
        ...executeOptions,
        queryId,
        traceContext: options?.traceContext ?? this.rootTraceContext,
      },
      priority: "next",
      reject,
      resolve,
      startReservation: reservation,
      traceContext: turnTraceContext,
    }),
  });
  // admission 已经完成；执行失败由现有 turn 事件/调用方消费，不制造 unhandled rejection。
  void completion.catch(() => undefined);
  return { completion, kind: "started", turnId };
}

function admissionIntent(
  intent: TurnInputIntentMetadata | undefined,
  admittedDelivery: "guide" | "queue",
): TurnInputIntentMetadata | undefined {
  return intent ? { ...intent, admittedDelivery } : undefined;
}
