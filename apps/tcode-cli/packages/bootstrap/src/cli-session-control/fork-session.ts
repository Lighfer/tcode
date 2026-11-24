import {
  createSessionId,
  SessionEventType,
  type SessionId,
  type SessionStorePort,
  type TraceContext,
  type TurnCompletePayload,
} from "@tcode/contracts";
import {
  SessionControlError,
  type AccessGrant,
  type CliScope,
  type CliSessionRef,
  type CliTrustedContext,
} from "@tcode/session-control/contracts";
import type { TCodeApp } from "../app/types.js";
import { resolveStableForkTargetFromTranscript } from "../tcode-protocol-v4/stable-fork-target.js";
import type { CliRootAppRequest } from "./contract.js";
import { commandIdFor, type Root } from "./helpers.js";

export interface ForkSessionExecutionContext {
  assertOpen(): void;
  attach(app: TCodeApp, owned: boolean, verified?: boolean): Root;
  createRootApp(input: CliRootAppRequest): Promise<TCodeApp>;
  ref(sessionId: string): CliSessionRef;
  releaseRootReservation(): void;
  reserveRoot(): void;
  roots: Map<string, Root>;
  sessionStore: SessionStorePort;
  trace(ctx: CliTrustedContext, sessionId: SessionId): TraceContext;
  validate(ctx: CliTrustedContext, grant: AccessGrant<CliScope>): void;
  workspacePath: string;
  writable(session: CliSessionRef): Root;
}

export async function executeCliForkSession(
  exec: ForkSessionExecutionContext,
  ctx: CliTrustedContext,
  input: { requestId: string; session: CliSessionRef; atMessage: string },
  grant: AccessGrant<CliScope>,
) {
  const rejected = (reason: string) =>
    ({ requestId: input.requestId, status: "rejected", reason }) as const;
  const source = exec.writable(input.session);
  const leaseId = commandIdFor(ctx, input.requestId);
  const lease = source.app.runtime.acquireForegroundPromotionLease({
    leaseId,
    mode: "idle-only",
    promotedInputId: leaseId,
  });
  if (lease.kind !== "acquired")
    return rejected("Fork requires an idle owner to validate independent permissions");
  try {
    const stored = await exec.sessionStore.getSession(source.app.sessionId);
    // 现有 stable fork 原子 bundle 会复制 permission；build 不会清掉 allow/deny/ask。
    // 无安全清除参数前只允许无持久权限规则、无后台写者的 idle 来源，绝不在 adapter 改库。
    if (
      !stored ||
      source.app.runtime.hasRunningBackgroundTasks() ||
      Object.keys(stored.permission ?? {}).some((key) => key !== "mode") ||
      (stored.permission?.mode && stored.permission.mode !== "build")
    )
      return rejected("Stable fork cannot copy session permission rules into an independent root");
    const messages = await exec.sessionStore.messages({ sessionID: source.app.sessionId });
    const boundary = messages.find((message) => message.info.id === input.atMessage);
    if (
      !boundary ||
      boundary.info.role !== "assistant" ||
      boundary.info.error ||
      !boundary.info.anchor?.turnId
    )
      return rejected("Message has no verifiable stable assistant boundary");
    if (boundary.info.mode !== "build")
      return rejected(
        "Stable fork cannot copy historical permission mode into an independent root",
      );
    const turnId = boundary.info.anchor.turnId;
    const events = await source.app.runtime.getSessionEventStore().getEvents(source.app.sessionId);
    const complete = events.find(
      (event) =>
        event.turnId === turnId &&
        event.type === SessionEventType.TurnComplete &&
        (event.payload as TurnCompletePayload).resultType === "success",
    );
    const laterAssistant = messages
      .slice(messages.indexOf(boundary) + 1)
      .some(
        (message) => message.info.role === "assistant" && message.info.anchor?.turnId === turnId,
      );
    if (!complete || laterAssistant)
      return rejected("Target turn is not a completed stable assistant boundary");
    const resolution = await resolveStableForkTargetFromTranscript({
      candidate: {
        productTurnId: boundary.info.anchor.productTurnId ?? turnId,
        transcriptTurnId: turnId,
        boundaryMessageId: input.atMessage,
        startMessageId: boundary.info.parentID,
      },
      messages,
      store: exec.sessionStore,
    });
    if (!resolution.ok) return rejected(resolution.reasonCode);
    exec.validate(ctx, grant);
    exec.reserveRoot();
    const childId = createSessionId();
    let committed = false;
    try {
      await source.app.runtime.forkStableConversationAtMessage({
        forkedSessionId: childId,
        target: resolution.target,
        goalBoundary: resolution.goalBoundary,
        sourceCommandId: commandIdFor(ctx, input.requestId),
        traceContext: exec.trace(ctx, source.app.sessionId),
      });
      committed = true;
      const app = await exec.createRootApp({
        sessionId: childId,
        cwd: exec.workspacePath,
        resume: true,
        traceContext: exec.trace(ctx, childId),
      });
      if (app.sessionId !== childId) {
        await app.close?.();
        throw new SessionControlError("conflict", "Factory returned a different fork session");
      }
      const root = exec.attach(app, true);
      exec.assertOpen();
      await app.resume({ traceContext: exec.trace(ctx, childId) });
      // 历史模型属于 fork 点；权限模式不沿 actor/fork 的旧 yolo 扩散。
      await app.setMode("build");
      root.prepared = true;
      return {
        requestId: input.requestId,
        status: "created" as const,
        session: exec.ref(childId),
      };
    } catch (error) {
      const root = exec.roots.get(childId);
      if (root) root.failure = error instanceof Error ? error.message : String(error);
      return {
        requestId: input.requestId,
        status: committed ? ("created" as const) : ("unknown" as const),
        session: exec.ref(childId),
        reason: error instanceof Error ? error.message : String(error),
      };
    } finally {
      exec.releaseRootReservation();
    }
  } finally {
    source.app.runtime.releaseForegroundPromotionLease(leaseId);
  }
}
