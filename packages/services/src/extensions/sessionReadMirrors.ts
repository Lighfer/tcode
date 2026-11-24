import {
  EXTENSION_API_VERSION,
  ExtensionError,
  MAX_SESSION_MIRRORS,
} from "@tcode/shared/extension-host";
import {
  TopicWireFrameAssembler,
  V4_WIRE_PROTOCOL_VERSION,
  conversationTopic,
  conversationTopicFrameSchema,
  type ConversationTopicWireCandidate,
} from "@tcode/shared/tcode-protocol-v4";
import type { TCodeAgentWorkspaceTarget } from "#src/tcode-agent/tcodeAgent.js";
import { createTCodeAgentConnectionScope } from "#src/tcode-agent/tcodeAgentConnectionScope.js";
import {
  applyMirrorFrame,
  deliverMirrorKind,
  deliverMirrorRows,
  describeSessionReadError,
  mirrorInteractionsOf,
  mirrorResetEvent,
  mirrorStateOf,
  workspaceKeyOf,
  type SessionReadConnection,
  type SessionReadMirror,
  type SessionReadRegistration,
  type SessionReadTarget,
  type SessionReadsDeps,
} from "#src/extensions/sessionReadHelpers.js";

/** 管理扩展会话只读镜像与 V4 主题连接生命周期；与 sessionReads.ts 分离以控制单文件长度。 */
export function createSessionReadMirrors(
  deps: Pick<SessionReadsDeps, "agent" | "currentGen" | "logger">,
  registrations: Set<SessionReadRegistration>,
) {
  const { logger } = deps;
  let connection: SessionReadConnection | null = null;
  const mirrors = new Map<string, SessionReadMirror>();

  const unsubscribeQuietly = async (
    current: SessionReadConnection,
    target: SessionReadTarget,
    subscriptionId: string,
  ) => {
    try {
      await current.scope.service.unsubscribeConversationV4({
        workspacePath: target.workspacePath,
        ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
        subscriptionId,
      });
    } catch (error) {
      logger.debug(
        undefined,
        `session mirror unsubscribe failed (${describeSessionReadError(error)})`,
      );
    }
  };

  const failMirror = (mirror: SessionReadMirror, reason: string) => {
    logger.warn(undefined, `session mirror failed session=${mirror.target.sessionId} (${reason})`);
    const error = new ExtensionError("unavailable", "the session is not available to read");
    for (const registration of mirror.registrations) {
      registration.disposed = true;
      registrations.delete(registration);
      registration.fail(error);
    }
    mirror.registrations.clear();
    closeMirror(mirror, true);
  };

  const closeMirror = (mirror: SessionReadMirror, unsubscribe: boolean) => {
    if (mirror.phase === "closed") return;
    const subscriptionId = mirror.subscriptionId;
    mirror.phase = "closed";
    mirror.attempt += 1;
    mirror.assembler.clear();
    mirror.snapshot = null;
    mirrors.delete(mirror.key);
    if (unsubscribe && connection && subscriptionId)
      void unsubscribeQuietly(connection, mirror.target, subscriptionId);
    logger.info(undefined, `session mirror released session=${mirror.target.sessionId}`);
  };

  const resync = (mirror: SessionReadMirror, reason: string) => {
    const current = connection;
    const subscriptionId = mirror.subscriptionId;
    if (!current || mirror.phase !== "live" || !subscriptionId) return;
    mirror.phase = "resyncing";
    const attempt = mirror.attempt;
    mirror.assembler.abort(mirror.topic, subscriptionId);
    logger.info(undefined, `session mirror resync session=${mirror.target.sessionId} (${reason})`);
    void current.scope.service
      .resyncConversationV4({
        workspacePath: mirror.target.workspacePath,
        ...(mirror.target.workspaceIdentity
          ? { workspaceIdentity: mirror.target.workspaceIdentity }
          : {}),
        subscriptionId,
        base: null,
        forceSnapshot: true,
      })
      .catch((error: unknown) => {
        if (attempt !== mirror.attempt || mirror.phase === "closed") return;
        failMirror(mirror, `resync failed: ${describeSessionReadError(error)}`);
      });
  };

  const subscribe = (mirror: SessionReadMirror, reason: string) => {
    const current = connection;
    if (!current || mirror.phase === "closed") return;
    mirror.attempt += 1;
    const attempt = mirror.attempt;
    mirror.phase = "subscribing";
    mirror.subscriptionId = null;
    mirror.assembler.clear();
    void (async () => {
      await current.ready;
      const result = await current.scope.service.subscribeConversationV4({
        workspacePath: mirror.target.workspacePath,
        ...(mirror.target.workspaceIdentity
          ? { workspaceIdentity: mirror.target.workspaceIdentity }
          : {}),
        sessionId: mirror.target.sessionId,
        visibility: "background",
      });
      if (attempt !== mirror.attempt || mirror.phase === "closed" || connection !== current) {
        void unsubscribeQuietly(current, mirror.target, result.ack.subscriptionId);
        return;
      }
      mirror.subscriptionId = result.ack.subscriptionId;
      logger.info(
        undefined,
        `session mirror subscribed session=${mirror.target.sessionId} connectionId=extension-host:${current.gen} mode=${result.ack.mode} (${reason})`,
      );
    })().catch((error: unknown) => {
      if (attempt !== mirror.attempt || mirror.phase === "closed" || connection !== current) return;
      failMirror(mirror, `subscribe failed: ${describeSessionReadError(error)}`);
    });
  };

  const acceptWire = (mirror: SessionReadMirror, wire: ConversationTopicWireCandidate) => {
    if (mirror.phase === "closed" || mirror.phase === "detached") return;
    if (mirror.subscriptionId && wire.subscriptionId !== mirror.subscriptionId) return;
    for (const event of mirror.assembler.accept(wire)) {
      if (event.kind === "fault") {
        logger.warn(
          undefined,
          `session mirror frame rejected session=${mirror.target.sessionId} reason=${event.fault.reasonCode}`,
        );
        resync(mirror, "assembly fault");
        return;
      }
      applyMirrorFrame(logger, mirror, event.frame, resync);
    }
  };

  const watchWorkspace = (current: SessionReadConnection, target: TCodeAgentWorkspaceTarget) => {
    const key = workspaceKeyOf(target);
    if (current.workspaces.has(key)) return;
    const workspace: TCodeAgentWorkspaceTarget = {
      workspacePath: target.workspacePath,
      ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
    };
    current.workspaces.set(key, [
      current.scope.service.onDynamicConversationFrame(workspace)((wire) => {
        for (const mirror of mirrors.values()) {
          if (mirror.topic === wire.topic && workspaceKeyOf(mirror.target) === key)
            acceptWire(mirror, wire);
        }
      }),
    ]);
  };

  const releaseConnection = (reason: string) => {
    const current = connection;
    if (!current) return;
    connection = null;
    for (const mirror of mirrors.values()) closeMirror(mirror, false);
    for (const disposables of current.workspaces.values()) {
      for (const disposable of disposables) disposable.dispose();
    }
    for (const disposable of current.runtime) disposable.dispose();
    void current.scope.dispose().catch((error: unknown) => {
      logger.warn(
        undefined,
        `session read connection dispose failed (${describeSessionReadError(error)})`,
      );
    });
    logger.info(
      undefined,
      `session read connection closed connectionId=extension-host:${current.gen} (${reason})`,
    );
  };

  const connect = (gen: number): SessionReadConnection => {
    if (connection?.gen === gen) return connection;
    if (deps.currentGen() !== gen)
      throw new ExtensionError("cancelled", "the extension host generation changed");
    if (!deps.agent) throw new ExtensionError("unavailable", "session reads are unavailable");
    releaseConnection("replaced");
    const agent = deps.agent;
    const connectionId = `extension-host:${gen}`;
    const scope = createTCodeAgentConnectionScope(agent, {
      connectionId,
      clientMode: "web-remote-replayable",
    });
    const ready = (async () => {
      await scope.service.helloConversationV4();
      await scope.service.initializeConversationV4({
        kind: "clientHello",
        protocolVersion: V4_WIRE_PROTOCOL_VERSION,
        clientId: "extension-host",
        appVersion: `extension-host/${EXTENSION_API_VERSION}`,
      });
    })();
    void ready.catch(() => undefined);
    const next: SessionReadConnection = { gen, scope, ready, workspaces: new Map(), runtime: [] };
    next.runtime.push(
      scope.service.onAgentRuntimeRestarted(({ workspaceKey }) => {
        for (const mirror of mirrors.values()) {
          if (workspaceKeyOf(mirror.target) === workspaceKey)
            subscribe(mirror, "runtime restarted");
        }
      }),
      ...(scope.service.onAgentRuntimeExited
        ? [
            scope.service.onAgentRuntimeExited(({ workspaceKey }) => {
              for (const mirror of mirrors.values()) {
                if (workspaceKeyOf(mirror.target) !== workspaceKey || mirror.phase === "closed")
                  continue;
                mirror.attempt += 1;
                mirror.phase = "detached";
                mirror.subscriptionId = null;
                mirror.assembler.clear();
                logger.info(
                  undefined,
                  `session mirror detached session=${mirror.target.sessionId}`,
                );
              }
            }),
          ]
        : []),
    );
    connection = next;
    logger.info(undefined, `session read connection open connectionId=${connectionId}`);
    return next;
  };

  const attach = (
    registration: SessionReadRegistration,
    target: SessionReadTarget,
    gen: number,
  ) => {
    const current = connect(gen);
    const key = `${workspaceKeyOf(target)}\0${target.sessionId}`;
    let mirror = mirrors.get(key);
    if (!mirror) {
      if (mirrors.size >= MAX_SESSION_MIRRORS)
        throw new ExtensionError(
          "limit-exceeded",
          `at most ${MAX_SESSION_MIRRORS} sessions can be read at the same time`,
        );
      mirror = {
        key,
        target,
        topic: conversationTopic(target.sessionId),
        assembler: new TopicWireFrameAssembler(conversationTopicFrameSchema),
        registrations: new Set(),
        attempt: 0,
        phase: "subscribing",
        subscriptionId: null,
        snapshot: null,
        rowBytes: new Map(),
        totalBytes: 0,
        stateKey: null,
        interactionsKey: null,
        lifecycleRevision: 0,
      };
      mirrors.set(key, mirror);
      watchWorkspace(current, target);
      subscribe(mirror, `first listener plugin=${registration.pluginId}`);
    }
    registration.mirror = mirror;
    mirror.registrations.add(registration);
    const snapshot = mirror.snapshot;
    if (snapshot && (mirror.phase === "live" || mirror.phase === "resyncing")) {
      if (registration.kind === "rows")
        deliverMirrorRows(logger, mirror, mirrorResetEvent(snapshot), registration);
      else if (registration.kind === "interactions")
        deliverMirrorKind(
          mirror,
          "interactions",
          mirrorInteractionsOf(mirror, snapshot),
          registration,
        );
      else deliverMirrorKind(mirror, "conversation", mirrorStateOf(mirror, snapshot), registration);
    }
  };

  const release = (registration: SessionReadRegistration) => {
    if (registration.disposed) return;
    registration.disposed = true;
    registrations.delete(registration);
    const mirror = registration.mirror;
    if (!mirror) return;
    mirror.registrations.delete(registration);
    if (mirror.registrations.size === 0) closeMirror(mirror, true);
  };

  return { connect, releaseConnection, attach, release };
}
