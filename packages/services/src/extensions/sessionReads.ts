import type { AppSessionRef } from "@tcode/session-control/contracts";
import {
  ExtensionError,
  MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN,
  type SessionConversationEvent,
  type SessionInteractionsEvent,
  type SessionRowsEvent,
  type SessionTargetInput,
} from "@tcode/shared/extension-host";
import type {
  CapabilityCallContext,
  CapabilitySubscription,
} from "#src/extensions/capabilityTypes.js";
import { createSessionListPump } from "#src/extensions/sessionListPump.js";
import {
  describeSessionReadError,
  type SessionInteractionsRead,
  type SessionReadRegistration,
  type SessionReadTarget,
  type SessionReads,
  type SessionReadsDeps,
} from "#src/extensions/sessionReadHelpers.js";
import { createSessionReadMirrors } from "#src/extensions/sessionReadMirrors.js";

export type { SessionInteractionsRead, SessionReads, SessionReadsDeps };

export function createSessionReads(deps: SessionReadsDeps): SessionReads {
  const { logger } = deps;
  const list = createSessionListPump({
    taskRows: deps.taskRows,
    localSourceServerId: deps.localSourceServerId,
    logger,
  });
  const registrations = new Set<SessionReadRegistration>();
  const { connect, releaseConnection, attach, release } = createSessionReadMirrors(
    deps,
    registrations,
  );

  const resolve = async (
    call: CapabilityCallContext,
    sessionId: string,
    capabilityId: string,
    kind?: SessionReadRegistration["kind"],
  ): Promise<SessionReadTarget> => {
    const runAs = kind === "interactions" ? "sessions.readSession" : capabilityId;
    const result = await deps.sessions.run(call, runAs, (ctx, control) =>
      control.readSession(ctx, { sessionId, view: "summary" }),
    );
    if (result.view !== "summary") throw new ExtensionError("internal", "unexpected session view");
    const session = result.summary.session as AppSessionRef;
    if (session.kind !== "app" || session.sourceServerId !== deps.localSourceServerId())
      throw new ExtensionError("forbidden", "only sessions on this device can be read");
    if (kind === "interactions") {
      if (!deps.controlScope)
        throw new ExtensionError("forbidden", "session approvals are not available");
      await deps.controlScope(call.pluginId, session);
    }
    return {
      workspacePath: session.workspacePath,
      ...(session.workspaceIdentity ? { workspaceIdentity: session.workspaceIdentity } : {}),
      sessionId: session.sessionId,
    };
  };

  const admitRegistration = (
    call: CapabilityCallContext,
    input: SessionTargetInput,
    kind: SessionReadRegistration["kind"],
    capabilityId: string,
    listener: (event: never) => void,
    fail: (error: ExtensionError) => void,
    oneShot = false,
  ): SessionReadRegistration | null => {
    const sessions = new Set(
      [...registrations]
        .filter((entry) => entry.pluginId === call.pluginId)
        .map((entry) => entry.sessionId),
    );
    if (!sessions.has(input.sessionId) && sessions.size >= MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN) {
      fail(
        new ExtensionError(
          "limit-exceeded",
          `at most ${MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN} sessions per plugin can be subscribed`,
        ),
      );
      return null;
    }
    const registration: SessionReadRegistration = {
      pluginId: call.pluginId,
      sessionId: input.sessionId,
      kind,
      ...(oneShot ? { oneShot } : {}),
      listener,
      fail,
      mirror: null,
      disposed: false,
    };
    registrations.add(registration);
    void resolve(call, input.sessionId, capabilityId, kind)
      .then((target) => {
        if (registration.disposed) return;
        attach(registration, target, call.gen);
      })
      .catch((error: unknown) => {
        if (registration.disposed) return;
        registration.disposed = true;
        registrations.delete(registration);
        fail(
          error instanceof ExtensionError
            ? error
            : new ExtensionError("unavailable", "the session is not available to read"),
        );
      });
    return registration;
  };

  const register =
    <E>(kind: SessionReadRegistration["kind"], capabilityId: string) =>
    (call: CapabilityCallContext, input: SessionTargetInput): CapabilitySubscription<E> =>
    (listener, fail) => {
      const registration = admitRegistration(
        call,
        input,
        kind,
        capabilityId,
        listener as (event: never) => void,
        fail,
      );
      return { dispose: () => (registration ? release(registration) : undefined) };
    };

  return {
    async readRows(call, input) {
      const target = await resolve(call, input.sessionId, "sessions.readRows");
      const current = connect(call.gen);
      try {
        await current.ready;
        const result = await current.scope.service.conversationRowsRangeV4({
          workspacePath: target.workspacePath,
          ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
          sessionId: target.sessionId,
          ...(input.beforeRowId !== undefined ? { beforeRowId: input.beforeRowId } : {}),
          limit: input.limit,
        });
        return {
          logEpoch: result.atLogEpoch,
          revision: result.atRevision,
          rows: result.rows,
          hasMore: result.hasMore,
        };
      } catch (error) {
        logger.warn(undefined, `sessions.readRows failed (${describeSessionReadError(error)})`);
        throw new ExtensionError("unavailable", "the session rows are not available to read");
      }
    },
    onDidChangeList: (call) => list.subscribe(call.pluginId),
    onDidChangeConversation: register<SessionConversationEvent>(
      "conversation",
      "sessions.onDidChangeConversation",
    ),
    onDidChangeRows: register<SessionRowsEvent>("rows", "sessions.onDidChangeRows"),
    onDidChangeInteractions: register<SessionInteractionsEvent>(
      "interactions",
      "sessions.onDidChangeInteractions",
    ),
    readInteractions(call, sessionId) {
      return new Promise<SessionInteractionsRead>((resolveRead, rejectRead) => {
        let settled = false;
        let registration: SessionReadRegistration | null = null;
        const finish = (outcome: () => void) => {
          if (settled) return;
          settled = true;
          if (registration) release(registration);
          outcome();
        };
        registration = admitRegistration(
          call,
          { sessionId },
          "interactions",
          "sessions.resolveInteraction",
          ((event: SessionInteractionsEvent) => {
            const target = registration?.mirror?.target;
            finish(() =>
              target
                ? resolveRead({ target: { ...target }, event })
                : rejectRead(
                    new ExtensionError("unavailable", "the session is not available to read"),
                  ),
            );
          }) as (event: never) => void,
          (error) => finish(() => rejectRead(error)),
          true,
        );
        if (settled && registration) release(registration);
      });
    },
    detach() {
      for (const registration of registrations) {
        registration.disposed = true;
        if (registration.oneShot)
          registration.fail(
            new ExtensionError("cancelled", "the extension host generation changed"),
          );
      }
      registrations.clear();
      releaseConnection("extension host detached");
    },
    dispose() {
      this.detach();
      list.dispose();
    },
  };
}
