import { createSessionId, type SessionId, type TraceContext } from "@tcode/contracts";
import type { SessionStorePort } from "@tcode/contracts";
import {
  SessionControlError,
  type AccessGrant,
  type CliScope,
  type CliSessionExecutionPort,
  type CliSessionQueryPort,
  type CliSessionRef,
  type CliTrustedContext,
  type CreateSessionResult,
  type SendToSessionResult,
} from "@tcode/session-control/contracts";
import type { CliSessionControlRuntimeOptions } from "./contract.js";
import { executeCliForkSession } from "./fork-session.js";
import {
  buildRootSummary,
  page,
  readVisibleMessages,
  scopeKey,
  storedRef,
  storedSummary,
  traceFor,
  type Root,
} from "./helpers.js";
import type { CliOperationObservations } from "./observation.js";

export interface CliModuleHandlerDeps {
  assertOpen: () => void;
  attach: (
    app: Awaited<ReturnType<CliSessionControlRuntimeOptions["createRootApp"]>>,
    owned: boolean,
    verified?: boolean,
  ) => Root;
  createRootApp: CliSessionControlRuntimeOptions["createRootApp"];
  listStored: (filter?: CliScope) => Promise<ReturnType<typeof storedSummary>[]>;
  observations: CliOperationObservations;
  owner: (session: CliSessionRef) => Root;
  readStored: (
    sessionId: string,
  ) => Promise<Awaited<ReturnType<SessionStorePort["getSession"]>> | undefined>;
  ref: (sessionId: string) => CliSessionRef;
  releaseRootReservation: () => void;
  remember: <T>(
    ctx: CliTrustedContext,
    action: string,
    input: { requestId: string },
    run: () => Promise<T>,
  ) => Promise<T>;
  reserveRoot: () => void;
  roots: Map<string, Root>;
  sessionStore: SessionStorePort;
  submit: (
    ctx: CliTrustedContext,
    root: Root,
    prompt: string,
    requestId: string,
    grant: AccessGrant<CliScope>,
  ) => Promise<SendToSessionResult<CliSessionRef>>;
  validate: (ctx: CliTrustedContext, grant: AccessGrant<CliScope>) => void;
  validateRead: (ctx: CliTrustedContext, grant: AccessGrant<CliScope>) => void;
  workspacePath: string;
  writable: (session: CliSessionRef) => Root;
}

export function createCliSessionsHandlers(deps: CliModuleHandlerDeps): CliSessionQueryPort {
  const {
    assertOpen,
    listStored,
    observations,
    owner,
    readStored,
    ref,
    roots,
    sessionStore,
    validateRead,
  } = deps;
  return {
    async resolveSession(ctx, sessionId) {
      assertOpen();
      owner(ctx.rootSession);
      if (roots.has(sessionId)) return ref(sessionId);
      const stored = await readStored(sessionId);
      return stored ? storedRef(stored) : undefined;
    },
    async listSessions(ctx, input, grant) {
      validateRead(ctx, grant);
      const items = ctx.readAnyLocalSession
        ? await listStored(undefined)
        : await Promise.all(
            [...roots.values()]
              .filter((root) => root.verified)
              .map((root) =>
                buildRootSummary({
                  observations,
                  ref,
                  root,
                  sessionStore,
                }),
              ),
          );
      const query = input.query?.toLocaleLowerCase();
      const paged = page(
        items
          .filter((item) => !query || item.title.toLocaleLowerCase().includes(query))
          .sort(
            (a, b) =>
              (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") ||
              a.session.sessionId.localeCompare(b.session.sessionId),
          ),
        input.cursor,
        input.limit,
      );
      return {
        sessions: paged.items,
        ...(paged.nextCursor ? { nextCursor: paged.nextCursor } : {}),
      };
    },
    async readSession(ctx, input, grant) {
      validateRead(ctx, grant);
      const root =
        roots.has(input.session.sessionId) || !ctx.readAnyLocalSession
          ? owner(input.session)
          : undefined;
      const stored = await readStored(input.session.sessionId);
      if (!root && (!stored || scopeKey(storedRef(stored)) !== scopeKey(input.session)))
        throw new SessionControlError("forbidden", "Session is not in the local session store");
      if (input.view === "summary")
        return {
          view: "summary",
          summary: root
            ? await buildRootSummary({
                observations,
                ref,
                root,
                sessionStore,
              })
            : storedSummary(stored!),
        };
      const visible = stored ? await readVisibleMessages(sessionStore, roots, stored) : [];
      const paged = page(visible, input.cursor, input.limit);
      return {
        view: "messages",
        session: input.session,
        messages: paged.items.map((message) => ({
          id: String(message.info.id),
          role: message.info.role,
          text: message.parts
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n"),
        })),
        ...(paged.nextCursor ? { nextCursor: paged.nextCursor } : {}),
      };
    },
  };
}

export function createCliExecutionHandlers(deps: CliModuleHandlerDeps): CliSessionExecutionPort {
  const {
    assertOpen,
    attach,
    createRootApp,
    ref,
    releaseRootReservation,
    remember,
    reserveRoot,
    roots,
    sessionStore,
    submit,
    validate,
    workspacePath,
    writable,
  } = deps;
  return {
    async createSession(ctx, input, grant) {
      validate(ctx, grant);
      return remember(
        ctx,
        "createSession",
        input,
        async (): Promise<CreateSessionResult<CliSessionRef>> => {
          validate(ctx, grant);
          reserveRoot();
          const sessionId = createSessionId();
          let app: Awaited<ReturnType<typeof createRootApp>> | undefined;
          try {
            app = await createRootApp({
              sessionId,
              cwd: workspacePath,
              resume: false,
              ...(input.model ? { model: input.model } : {}),
              traceContext: traceFor(roots, ctx, sessionId),
            });
            if (app.sessionId !== sessionId) {
              await app.close?.();
              throw new SessionControlError("conflict", "Factory returned a different session");
            }
            const root = attach(app, true);
            assertOpen();
            await app.setMode("build");
            await app.runtime.ensureSessionPersistedForExternalActivity(input.prompt, {
              traceContext: traceFor(roots, ctx, sessionId),
            });
            validate(ctx, grant);
            const first = await submit(ctx, root, input.prompt, input.requestId, grant);
            return {
              requestId: input.requestId,
              creation: "created",
              firstInput: first.admission,
              delivery: first.delivery,
              session: first.session,
              operation: first.operation,
              ...(first.reason ? { reason: first.reason } : {}),
            };
          } catch (error) {
            const root = roots.get(sessionId);
            if (root) root.failure = error instanceof Error ? error.message : String(error);
            return {
              requestId: input.requestId,
              creation: app ? "created" : "unknown",
              firstInput: "unknown",
              delivery: "unknown",
              session: ref(sessionId),
              reason: error instanceof Error ? error.message : String(error),
            };
          } finally {
            releaseRootReservation();
          }
        },
      );
    },
    async sendToSession(ctx, input, grant) {
      validate(ctx, grant);
      return remember(ctx, "sendToSession", input, async () => {
        validate(ctx, grant);
        return submit(ctx, writable(input.session), input.prompt, input.requestId, grant);
      });
    },
    async interruptSession(ctx, input, grant) {
      validate(ctx, grant);
      return remember(ctx, "interruptSession", input, async () => {
        validate(ctx, grant);
        const result = writable(input.session).app.runtime.stopActiveForegroundExecution({
          expectedForegroundExecutionId: input.expectedExecutionId,
          reason: "CLI session control interrupt",
        });
        return result.kind === "stopped"
          ? { requestId: input.requestId, status: "applied" as const }
          : {
              requestId: input.requestId,
              status: "rejected" as const,
              reason: result.kind === "mismatch" ? "Execution changed" : "No active execution",
            };
      });
    },
    async renameSession(ctx, input, grant) {
      validate(ctx, grant);
      return remember(ctx, "renameSession", input, async () => {
        validate(ctx, grant);
        const root = writable(input.session);
        await root.app.setCustomSessionTitle({
          title: input.title,
          traceContext: traceFor(roots, ctx, root.app.sessionId),
        });
        return { requestId: input.requestId, status: "applied" as const };
      });
    },
    async forkSession(ctx, input, grant) {
      validate(ctx, grant);
      return remember(ctx, "forkSession", input, async () => {
        return executeCliForkSession(
          {
            assertOpen,
            attach,
            createRootApp,
            ref,
            releaseRootReservation,
            reserveRoot,
            roots,
            sessionStore,
            trace: (c: CliTrustedContext, sid: SessionId): TraceContext => traceFor(roots, c, sid),
            validate,
            workspacePath,
            writable,
          },
          ctx,
          input,
          grant,
        );
      });
    },
  };
}
