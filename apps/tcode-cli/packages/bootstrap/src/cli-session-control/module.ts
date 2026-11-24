import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { SessionId } from "@tcode/contracts";
import { createCliSessionControl } from "@tcode/session-control/cli";
import {
  SessionControlError,
  type AccessGrant,
  type CliScope,
  type CliSessionRef,
  type CliTrustedContext,
  type SendToSessionResult,
  type SessionSummary,
} from "@tcode/session-control/contracts";
import type { TCodeApp } from "../app/types.js";
import type { CliSessionControlRuntime, CliSessionControlRuntimeOptions } from "./contract.js";
import {
  CLOSE_REASON,
  MAX_LISTED_SESSIONS,
  buildRootSummary,
  closeOwnedRoot,
  commandIdFor,
  digest,
  scopeKey,
  storedRef,
  storedSummary,
  traceFor,
  trackCompletion,
  type RequestReceipt,
  type Root,
} from "./helpers.js";
import {
  createCliExecutionHandlers,
  createCliSessionsHandlers,
  type CliModuleHandlerDeps,
} from "./module-handlers.js";
import { CliOperationObservations } from "./observation.js";

export type {
  CliRootAppRequest,
  CliSessionControlRuntime,
  CliSessionControlRuntimeOptions,
} from "./contract.js";

const DEFAULT_MAX_REQUESTS = 4096;
const DEFAULT_MAX_ROOTS = 128;
const NO_OWNER =
  "No reachable independent CLI owner is registered for this session; history will not be restored";

export function createCliSessionControlRuntime(
  options: CliSessionControlRuntimeOptions,
): CliSessionControlRuntime {
  const epoch = randomUUID();
  const maxRequests = options.limits?.requests ?? DEFAULT_MAX_REQUESTS;
  const maxRoots = options.limits?.roots ?? DEFAULT_MAX_ROOTS;
  if (![maxRequests, maxRoots].every((value) => Number.isSafeInteger(value) && value > 0))
    throw new SessionControlError("invalid_input", "CLI owner capacity must be a positive integer");
  let rootReservations = 0;
  const workspace: CliScope = {
    ...options.workspace,
    workspacePath: resolve(options.workspace.workspacePath),
  };
  const roots = new Map<string, Root>();
  // 这是创建/请求 owner 的回执，不是第二份 accepted input queue；执行队列仍只归 Core。
  const receipts = new Map<string, RequestReceipt>();
  const observations = new CliOperationObservations(epoch);
  const pendingMutations = new Set<Promise<unknown>>();
  let closing = false;
  let closePromise: Promise<void> | undefined;

  function assertOpen(): void {
    if (closing)
      throw new SessionControlError("unavailable", "CLI session control owner is closed");
  }
  function ref(sessionId: string): CliSessionRef {
    return { ...workspace, sessionId };
  }
  function owner(session: CliSessionRef): Root {
    if (
      scopeKey(session) !== scopeKey(workspace) ||
      resolve(session.workspacePath) !== workspace.workspacePath
    )
      throw new SessionControlError("forbidden", "Session workspace does not match this owner");
    const root = roots.get(session.sessionId);
    if (!root) throw new SessionControlError("unavailable", NO_OWNER);
    return root;
  }
  function writable(session: CliSessionRef): Root {
    const root = owner(session);
    if (root.failure) throw new SessionControlError("unavailable", root.failure);
    if (!root.verified)
      throw new SessionControlError(
        "unavailable",
        "Session source is not verified as an independent CLI root",
      );
    return root;
  }
  function reserveRoot(): void {
    if (roots.size + rootReservations >= maxRoots)
      throw new SessionControlError("unavailable", "CLI root capacity reached");
    rootReservations += 1;
  }
  function fence(ctx: CliTrustedContext): string {
    return digest([epoch, ctx.callerId, ctx.rootSession]);
  }
  function validate(ctx: CliTrustedContext, grant: AccessGrant<CliScope>): void {
    assertOpen();
    owner(ctx.rootSession);
    if (
      grant.fence !== fence(ctx) ||
      scopeKey(grant.scope) !== scopeKey(workspace) ||
      !ctx.allowedScopes.some((scope) => scopeKey(scope) === scopeKey(workspace))
    ) {
      throw new SessionControlError(
        "forbidden",
        "CLI authorization scope or owner generation changed",
      );
    }
  }
  function validateRead(ctx: CliTrustedContext, grant: AccessGrant<CliScope>): void {
    if (!ctx.readAnyLocalSession) return validate(ctx, grant);
    assertOpen();
    owner(ctx.rootSession);
    if (grant.fence !== fence(ctx))
      throw new SessionControlError("forbidden", "CLI owner generation changed");
  }
  async function listStored(filter?: CliScope): Promise<SessionSummary<CliSessionRef>[]> {
    const stored = await options.sessionStore.listSessions({
      roots: true,
      ...(filter ? { directory: resolve(filter.workspacePath) } : {}),
      limit: MAX_LISTED_SESSIONS,
    });
    return Promise.all(
      stored
        .filter((item) => !filter || scopeKey(storedRef(item)) === scopeKey(filter))
        .map((item) => {
          const root = roots.get(item.id);
          return root?.verified
            ? buildRootSummary({ observations, ref, root, sessionStore: options.sessionStore })
            : storedSummary(item);
        }),
    );
  }
  function remember<T>(
    ctx: CliTrustedContext,
    action: string,
    input: { requestId: string },
    run: () => Promise<T>,
  ): Promise<T> {
    const key = digest([ctx.callerId, ctx.rootSession, input.requestId]);
    const fingerprint = digest([action, input]);
    const previous = receipts.get(key);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new SessionControlError(
          "conflict",
          "requestId already belongs to a different request",
        );
      return previous.result as Promise<T>;
    }
    if (receipts.size >= maxRequests)
      throw new SessionControlError(
        "unavailable",
        "CLI request capacity reached; existing receipts remain queryable",
      );
    const result = Promise.resolve().then(run);
    receipts.set(key, { fingerprint, result });
    pendingMutations.add(result);
    void result.then(
      () => pendingMutations.delete(result),
      () => pendingMutations.delete(result),
    );
    return result;
  }
  function attach(app: TCodeApp, owned: boolean, verified = true): Root {
    if (roots.has(app.sessionId)) {
      const existing = roots.get(app.sessionId)!;
      if (existing.app !== app)
        throw new SessionControlError("conflict", "A different runtime already owns this session");
      return existing;
    }
    const root: Root = {
      app,
      owned,
      verified,
      prepared: false,
      signal: new AbortController(),
      completions: new Set(),
      unsubscribe: app.runtime.subscribeEvents({
        onSessionEvent: (event) => observations.onEvent(event),
      }),
    };
    roots.set(app.sessionId, root);
    return root;
  }
  async function readStored(sessionId: string) {
    return (await options.sessionStore.getSession(sessionId as SessionId)) ?? undefined;
  }
  async function submit(
    ctx: CliTrustedContext,
    root: Root,
    prompt: string,
    requestId: string,
    grant: AccessGrant<CliScope>,
  ): Promise<SendToSessionResult<CliSessionRef>> {
    const session = ref(root.app.sessionId);
    const operation = {
      session,
      sessionId: session.sessionId,
      commandId: commandIdFor(ctx, requestId),
    };
    const observed = observations.register(operation);
    const executionOptions = {
      inputId: operation.commandId,
      abortSignal: root.signal.signal,
      traceContext: traceFor(roots, ctx, root.app.sessionId),
    };
    const watch = (completion: ReturnType<TCodeApp["submitPrompt"]>): void => {
      trackCompletion(
        root,
        completion.then(
          (result) => {
            for (const event of result.events) observations.onEvent(event);
            if (!["completed", "interrupted", "failed"].includes(observed.snapshot.status))
              observations.update(observed, "unknown", {
                reason: "Runtime completed without a correlated terminal event",
              });
          },
          (error: unknown) =>
            observations.update(observed, root.signal.signal.aborted ? "interrupted" : "failed", {
              reason: error instanceof Error ? error.message : String(error),
            }),
        ),
      );
    };
    try {
      if (!root.owned && root.app.runtime.getActiveForegroundExecutionId()) root.prepared = true;
      if (root.preparation) await root.preparation;
      validate(ctx, grant);
      if (root.failure) throw new SessionControlError("unavailable", root.failure);
      if (root.prepared) {
        const queued = root.app.runtime.hasActiveOrQueuedTurnWork();
        const completion = root.app.runtime.executeTurn(prompt, undefined, executionOptions);
        if (queued) observations.update(observed, "queued");
        watch(completion);
        return {
          session,
          operation,
          requestId,
          admission: "accepted",
          delivery: queued ? "queued" : "start_now",
        };
      }
      const prepare = (async () => {
        const admission = await root.app.sendInput(prompt, {
          ...executionOptions,
          requireIdle: true,
        });
        if (admission.kind !== "started_turn") return admission;
        root.prepared = true;
        observed.turnId = admission.turnId;
        watch(admission.completion);
        return admission;
      })();
      root.preparation = prepare.then(
        () => undefined,
        () => undefined,
      );
      const admission = await prepare;
      if (admission.kind !== "started_turn") {
        observations.update(observed, "failed", { reason: "Initial execution was not admitted" });
        return {
          session,
          operation,
          requestId,
          admission: "rejected",
          delivery: "none",
          reason: "Initial execution was not admitted",
        };
      }
      return { requestId, session, operation, admission: "accepted", delivery: "start_now" };
    } catch (error) {
      observations.update(observed, "unknown", {
        reason: error instanceof Error ? error.message : String(error),
      });
      observed.settle();
      return {
        session,
        operation,
        requestId,
        admission: "unknown",
        delivery: "unknown",
        reason: "Input admission failed without a conclusive receipt",
      };
    }
  }

  const handlerDeps: CliModuleHandlerDeps = {
    assertOpen,
    attach,
    createRootApp: options.createRootApp,
    listStored,
    observations,
    owner,
    readStored,
    ref,
    releaseRootReservation: () => {
      rootReservations -= 1;
    },
    remember,
    reserveRoot,
    roots,
    sessionStore: options.sessionStore,
    submit,
    validate,
    validateRead,
    workspacePath: workspace.workspacePath,
    writable,
  };

  const control = createCliSessionControl({
    access: {
      async authorize(ctx, request) {
        assertOpen();
        owner(ctx.rootSession);
        if (
          (ctx as CliTrustedContext).readAnyLocalSession &&
          (request.action === "listSessions" || request.action === "readSession")
        )
          return { scope: request.scope, fence: fence(ctx) };
        if (scopeKey(request.scope) !== scopeKey(workspace))
          throw new SessionControlError(
            "forbidden",
            "This CLI owner is bound to a different workspace",
          );
        if (request.session) {
          const target = owner(request.session);
          if (!target.verified)
            throw new SessionControlError(
              "unavailable",
              "Session source is not verified as an independent CLI root",
            );
        }
        return { scope: workspace, fence: fence(ctx) };
      },
    },
    sessions: createCliSessionsHandlers(handlerDeps),
    execution: createCliExecutionHandlers(handlerDeps),
    observations: {
      async open(ctx, operation, signal, grant) {
        validate(ctx, grant);
        owner(operation.session);
        return observations.open(operation, signal);
      },
    },
    deadlines: {
      create(timeoutMs) {
        let timer: ReturnType<typeof setTimeout>;
        const expired = new Promise<void>((resolveDeadline) => {
          timer = setTimeout(resolveDeadline, timeoutMs);
        });
        return { expired, close: () => clearTimeout(timer) };
      },
    },
  });

  return {
    control,
    attachRoot(app, provenance) {
      assertOpen();
      const root = attach(app, false, provenance === "new-independent-root");
      root.prepared = app.runtime.hasActiveOrQueuedTurnWork();
    },
    close() {
      if (closePromise) return closePromise;
      closing = true;
      for (const root of roots.values())
        if (root.owned) {
          root.app.runtime.beginShutdown();
          root.signal.abort(new Error(CLOSE_REASON));
          root.app.runtime.stopActiveForegroundExecution({ reason: CLOSE_REASON });
        }
      closePromise = (async () => {
        await Promise.allSettled(pendingMutations);
        const results = await Promise.allSettled([...roots.values()].map(closeOwnedRoot));
        observations.close();
        for (const root of roots.values()) root.unsubscribe();
        const errors = results
          .filter((result): result is PromiseRejectedResult => result.status === "rejected")
          .map((result) => result.reason);
        if (errors.length) throw new AggregateError(errors, "CLI roots could not close cleanly");
      })();
      return closePromise;
    },
  };
}
