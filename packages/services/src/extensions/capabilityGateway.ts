import type { Event, IDisposable } from "@tcode/rpc";
import {
  ExtensionError,
  capabilityCallInputSchema,
  capabilitySubscribeInputSchema,
  getCapabilityDef,
  grantsCover,
  isExtensionError,
  isProtocolCompatible,
  type CapabilityDef,
  type CapabilityId,
  type CapabilityInput,
  type CapabilityOutput,
  type CapabilitySubscriptionMessage,
  type ExtensionCapabilityTable,
  type ExtensionGrant,
  type ExtensionProtocols,
  type IExtensionWindowChannel,
} from "@tcode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type {
  CapabilityCallContext,
  CapabilitySubscription,
} from "#src/extensions/capabilityTypes.js";
import type { SessionsBackend } from "#src/extensions/sessionsBackend.js";
import type { SessionReads } from "#src/extensions/sessionReads.js";
import type { SessionControls } from "#src/extensions/sessionControls.js";
import type { ContextPump } from "#src/extensions/contextPump.js";
import type { ExtensionDraftRelay } from "#src/extensions/draftRelay.js";
import type { GrantRequestRelay } from "#src/extensions/grantRequestRelay.js";
import type { NotificationRelay } from "#src/extensions/notificationRelay.js";
import type { PluginProjects } from "#src/extensions/pluginProjects.js";
import type { EnvState } from "#src/extensions/envState.js";
import type { GenerationPump } from "#src/extensions/generationPump.js";
import type { ModelsBackend } from "#src/extensions/modelsBackend.js";
import type { SettingsBackend } from "#src/extensions/settingsBackend.js";
import type { ExtensionViewRelay } from "#src/extensions/viewRelay.js";
import type { WorkbenchState } from "#src/extensions/workbenchState.js";

export type { CapabilityCallContext, CapabilitySubscription };

export type CapabilityHandler<K extends CapabilityId> =
  ExtensionCapabilityTable[K]["kind"] extends "call"
    ? (input: CapabilityInput<K>, call: CapabilityCallContext) => Promise<CapabilityOutput<K>>
    : (
        input: CapabilityInput<K>,
        call: CapabilityCallContext,
      ) => CapabilitySubscription<CapabilityOutput<K>>;

export type CapabilityHandlerMap = { [K in CapabilityId]: CapabilityHandler<K> };

export interface CapabilityBackends {
  workbench: WorkbenchState;
  env: EnvState;
  context: ContextPump;
  generation: GenerationPump;
  models: ModelsBackend;
  views: ExtensionViewRelay;
  settings: SettingsBackend;
  sessions: SessionsBackend;
  pluginProjects: PluginProjects;
  reads: SessionReads;
  controls: SessionControls;
  drafts: ExtensionDraftRelay;
  grantRequests: GrantRequestRelay;
  notifications: NotificationRelay;
}

export function createCapabilityHandlers(backends: CapabilityBackends) {
  return {
    "context.get": (input) => backends.context.get(input.sessionId),
    "context.onDidChange": () => backends.context.onDidChange,
    "models.onDidGenerate": () => backends.generation.onDidGenerate,
    "models.list": () => backends.models.list(),
    "workbench.visibleSessions": async () => backends.workbench.sessions(),
    "workbench.onDidChange": () => (listener) => {
      listener({ sessions: backends.workbench.sessions() });
      return backends.workbench.onDidChangeSessions((sessions) => listener({ sessions }));
    },
    "workbench.startDraft": (input, call) => backends.drafts.requestStart(call.pluginId, input),
    "env.get": async () => {
      const env = backends.env.current();
      if (!env)
        throw new ExtensionError("host-unavailable", "no window has reported the app environment");
      return env;
    },
    "env.onDidChange": () => (listener) => {
      const env = backends.env.current();
      if (env) listener(env);
      return backends.env.onDidChange(listener);
    },
    "views.open": (input, call) => backends.views.requestOpen(call.pluginId, input),
    "grants.request": (_input, call) => backends.grantRequests.request(call.pluginId),
    "notifications.show": (input, call) => backends.notifications.show(call.pluginId, input),
    "settings.get": (_input, call) => backends.settings.get(call.pluginId),
    "settings.onDidChange": (_input, call) => backends.settings.onDidChange(call.pluginId),
    "sessions.listProjects": (input, call) =>
      backends.sessions.run(call, "sessions.listProjects", (ctx, control) =>
        control.listProjects(ctx, input),
      ),
    "sessions.listSessions": (input, call) =>
      backends.sessions.run(call, "sessions.listSessions", (ctx, control) =>
        control.listSessions(ctx, input),
      ),
    "sessions.readSession": (input, call) =>
      backends.sessions.run(call, "sessions.readSession", (ctx, control) =>
        control.readSession(ctx, input),
      ),
    "sessions.waitSessions": (input, call) =>
      backends.sessions.run(call, "sessions.waitSessions", (ctx, control) =>
        control.waitSessions(ctx, input),
      ),
    "sessions.createSession": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.createSession",
        async (ctx, control) => {
          if (input.mode === "yolo") backends.controls.assertFullAccess(call.pluginId);
          if (input.mode && input.project) {
            const allowed = await backends.pluginProjects.projectIds(call.pluginId);
            if (!allowed.has(input.project.projectId))
              throw new ExtensionError(
                "forbidden",
                "a permission mode can only be chosen for sessions in the plugin's project",
              );
          }
          return control.createSession(ctx, {
            ...input,
            project: input.project ?? (await backends.pluginProjects.ensure(call.pluginId)),
          });
        },
        input,
      ),
    "sessions.forkSession": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.forkSession",
        (ctx, control) => control.forkSession(ctx, input),
        input,
      ),
    "sessions.sendToSession": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.sendToSession",
        (ctx, control) => control.sendToSession(ctx, input),
        input,
      ),
    "sessions.interruptSession": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.interruptSession",
        (ctx, control) => control.interruptSession(ctx, input),
        input,
      ),
    "sessions.renameSession": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.renameSession",
        (ctx, control) => control.renameSession(ctx, input),
        input,
      ),
    "sessions.openSession": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.openSession",
        (ctx, control) => control.openSession(ctx, input),
        input,
      ),
    "sessions.setSessionArchived": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.setSessionArchived",
        (ctx, control) => control.setSessionArchived(ctx, input),
        input,
      ),
    "sessions.setSessionPinned": (input, call) =>
      backends.sessions.run(
        call,
        "sessions.setSessionPinned",
        (ctx, control) => control.setSessionPinned(ctx, input),
        input,
      ),
    "sessions.readRows": (input, call) => backends.reads.readRows(call, input),
    "sessions.onDidChangeList": (_input, call) => backends.reads.onDidChangeList(call),
    "sessions.onDidChangeConversation": (input, call) =>
      backends.reads.onDidChangeConversation(call, input),
    "sessions.onDidChangeRows": (input, call) => backends.reads.onDidChangeRows(call, input),
    "sessions.onDidChangeInteractions": (input, call) =>
      backends.reads.onDidChangeInteractions(call, input),
    "sessions.resolveInteraction": (input, call) =>
      backends.controls.resolveInteraction(call, input),
    "sessions.setPermissionMode": (input, call) => backends.controls.setPermissionMode(call, input),
    "settings.update": (input, call) => backends.settings.update(call.pluginId, input),
  } satisfies CapabilityHandlerMap;
}

export interface CapabilityGrantFacts {
  declared(
    pluginId: string,
  ): { grants: readonly ExtensionGrant[]; protocols: ExtensionProtocols } | null;
  granted(pluginId: string, grant: ExtensionGrant): boolean;
  onDidChange: Event<void>;
}

/** 单代扩展进程连接上的能力网关：依次校验输入、清单声明、协议兼容性与用户授权。 */
export function createCapabilityGateway(
  handlers: CapabilityHandlerMap,
  facts: CapabilityGrantFacts,
  logger: Pick<ServiceLogger, "debug">,
  gen: number,
): IExtensionWindowChannel {
  const assertGranted = (pluginId: string, capabilityId: string, def: CapabilityDef) => {
    if (def.grant === "none") return;
    const declared = facts.declared(pluginId);
    if (!declared || !grantsCover(declared.grants, def.grant)) {
      throw new ExtensionError(
        "not-declared",
        `${capabilityId} needs ${def.grant}; declare it in extension.grants`,
      );
    }
    if (def.protocol && !isProtocolCompatible(declared.protocols, def.protocol)) {
      throw new ExtensionError(
        "incompatible",
        `${capabilityId}: extension.protocols.${def.protocol} does not match this host`,
      );
    }
    if (!facts.granted(pluginId, def.grant)) {
      throw new ExtensionError("not-granted", `${capabilityId} needs ${def.grant}`);
    }
  };
  const admit = (raw: unknown, kind: "call" | "subscribe") => {
    const parsed = (
      kind === "call" ? capabilityCallInputSchema : capabilitySubscribeInputSchema
    ).safeParse(raw);
    if (!parsed.success) throw new ExtensionError("invalid-input", parsed.error.message);
    const { pluginId, capabilityId, input } = parsed.data;
    const def = getCapabilityDef(capabilityId);
    if (!def || def.kind !== kind) {
      throw new ExtensionError("not-declared", `unknown capability: ${capabilityId}`);
    }
    const checked = def.input.safeParse(input);
    if (!checked.success) {
      throw new ExtensionError("invalid-input", `${capabilityId}: ${checked.error.message}`);
    }
    assertGranted(pluginId, capabilityId, def);
    if (kind === "call") {
      logger.debug(undefined, `audit call ${capabilityId} plugin=${pluginId} gen=${gen}`);
    }
    const handler = (handlers as Record<string, unknown>)[capabilityId];
    if (typeof handler !== "function") {
      throw new ExtensionError("internal", `capability has no handler: ${capabilityId}`);
    }
    return {
      handler: handler as (input: unknown, call: CapabilityCallContext) => unknown,
      input: checked.data,
      pluginId,
      capabilityId,
      def,
    };
  };
  const toMessage = (error: unknown, capabilityId: string): CapabilitySubscriptionMessage => {
    if (isExtensionError(error)) return { kind: "error", code: error.code, message: error.message };
    return { kind: "error", code: "internal", message: `${capabilityId} failed` };
  };
  return {
    async call(raw) {
      const { handler, input, pluginId } = admit(raw, "call");
      return handler(input, { pluginId, gen });
    },
    onDynamicSubscribe(raw) {
      return (listener) => {
        const label = (() => {
          const parsed = capabilitySubscribeInputSchema.safeParse(raw);
          return parsed.success
            ? `${parsed.data.capabilityId} plugin=${parsed.data.pluginId} gen=${gen}`
            : `invalid gen=${gen}`;
        })();
        let admitted: ReturnType<typeof admit>;
        try {
          admitted = admit(raw, "subscribe");
        } catch (error) {
          const message = toMessage(error, "subscription");
          logger.debug(
            undefined,
            `subscription rejected ${label} ${message.kind === "error" ? message.code : ""}`,
          );
          listener(message);
          return { dispose() {} };
        }
        const { handler, input, pluginId, capabilityId, def } = admitted;
        let closed = false;
        let inner: IDisposable | null = null;
        let grantWatch: IDisposable | null = null;
        const close = () => {
          closed = true;
          inner?.dispose();
          inner = null;
          grantWatch?.dispose();
          grantWatch = null;
        };
        const end = (error: unknown) => {
          if (closed) return;
          close();
          const message = toMessage(error, capabilityId);
          logger.debug(
            undefined,
            `subscription ended ${label} ${message.kind === "error" ? message.code : ""}`,
          );
          listener(message);
        };
        const subscribe = handler(input, { pluginId, gen }) as CapabilitySubscription<unknown>;
        try {
          const subscription = subscribe((event) => {
            if (!closed) listener({ kind: "event", event });
          }, end);
          if (closed) subscription.dispose();
          else inner = subscription;
        } catch (error) {
          end(error);
          return { dispose() {} };
        }
        if (!closed && def.grant !== "none") {
          grantWatch = facts.onDidChange(() => {
            try {
              assertGranted(pluginId, capabilityId, def);
            } catch (error) {
              end(error);
            }
          });
        }
        if (!closed) logger.debug(undefined, `subscription open ${label}`);
        return {
          dispose() {
            if (closed) return;
            close();
            logger.debug(undefined, `subscription close ${label}`);
          },
        };
      };
    },
  };
}
