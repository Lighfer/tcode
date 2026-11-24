import {
  ExtensionError,
  getCapabilityDef,
  isExtensionError,
  type ExtensionAuditEntry,
  type ExtensionErrorCode,
  type ExtensionGrant,
} from "@tcode/shared/extension-host";
import {
  SessionControlError,
  type AppSessionControl,
  type AppTrustedContext,
  type SessionControlErrorCode,
} from "@tcode/session-control/contracts";
import type {
  AppControlClientBinding,
  AppControlServiceHandle,
} from "#src/app-control/contract.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import { buildSessionWriteAudit } from "#src/extensions/sessionsAudit.js";

export const MAX_WAITS_PER_PLUGIN = 4;

const WAIT_CAPABILITY = "sessions.waitSessions";

const SESSION_CONTROL_ERROR_CODES: Partial<Record<SessionControlErrorCode, ExtensionErrorCode>> = {
  invalid_input: "invalid-input",
  forbidden: "forbidden",
  unavailable: "unavailable",
  conflict: "conflict",
  cancelled: "cancelled",
};

export interface SessionsBackendCall {
  pluginId: string;
  gen: number;
}

export interface SessionsBackendDeps {
  appControl: AppControlServiceHandle | undefined;
  currentGen(): number | null;
  covers(pluginId: string, grant: ExtensionGrant): boolean;
  audit?: { append(entry: Omit<ExtensionAuditEntry, "v" | "ts">): Promise<void> };
  logger: Pick<ServiceLogger, "warn">;
}

export interface SessionAuditDetails {
  interactionKind?: "permission" | "userInput";
  choice?: string;
  mode?: string;
}

export interface SessionsBackend {
  run<T>(
    call: SessionsBackendCall,
    capabilityId: string,
    invoke: (ctx: AppTrustedContext, control: AppSessionControl) => Promise<T>,
    input?: unknown,
    details?: SessionAuditDetails,
  ): Promise<T>;
  abortPlugin(pluginId: string): void;
  abortAll(): void;
}

interface InFlight {
  controller: AbortController;
  wait: boolean;
}

export function createSessionsBackend(deps: SessionsBackendDeps): SessionsBackend {
  const inFlight = new Map<string, Set<InFlight>>();

  const register = (pluginId: string, entry: InFlight) => {
    let entries = inFlight.get(pluginId);
    if (!entries) inFlight.set(pluginId, (entries = new Set()));
    entries.add(entry);
    return () => {
      entries.delete(entry);
      if (entries.size === 0 && inFlight.get(pluginId) === entries) inFlight.delete(pluginId);
    };
  };

  const toExtensionError = (error: unknown, capabilityId: string): ExtensionError => {
    if (error instanceof ExtensionError) return error;
    if (isExtensionError(error)) return new ExtensionError(error.code, error.message);
    if (error instanceof SessionControlError) {
      const code = SESSION_CONTROL_ERROR_CODES[error.code];
      if (code) return new ExtensionError(code, error.message);
      deps.logger.warn(undefined, `${capabilityId} failed with session-control ${error.code}`);
      return new ExtensionError("internal", `${capabilityId} failed`);
    }
    deps.logger.warn(
      undefined,
      `${capabilityId} failed (${error instanceof Error ? error.name : typeof error})`,
    );
    return new ExtensionError("internal", `${capabilityId} failed`);
  };

  return {
    async run(call, capabilityId, invoke, input, details) {
      const def = getCapabilityDef(capabilityId);
      const grant = def?.grant;
      if (!grant || grant === "none")
        throw new ExtensionError("internal", `${capabilityId} is not a session capability`);
      const handle = deps.appControl;
      if (!handle) throw new ExtensionError("unavailable", "session control is unavailable");
      const { pluginId, gen } = call;
      const wait = capabilityId === WAIT_CAPABILITY;
      const write = grant === "sessions.write";
      if (wait) {
        const waits = [...(inFlight.get(pluginId) ?? [])].filter((entry) => entry.wait).length;
        if (waits >= MAX_WAITS_PER_PLUGIN)
          throw new ExtensionError(
            "limit-exceeded",
            `at most ${MAX_WAITS_PER_PLUGIN} waitSessions calls may be in flight per plugin`,
          );
      }
      const assertAllowed = () => {
        if (deps.currentGen() !== gen)
          throw new ExtensionError("cancelled", "the extension host generation changed");
        if (!deps.covers(pluginId, grant))
          throw new ExtensionError("not-granted", `${grant} is not granted`);
      };
      const entry: InFlight = { controller: new AbortController(), wait };
      const unregister = register(pluginId, entry);
      const binding: AppControlClientBinding = {
        kind: "client",
        clientId: `extension:${pluginId}`,
        connectionId: `extension-host:${gen}:${pluginId}`,
        sourceServerId: handle.sourceServerId,
        ...(write ? { inputSource: { kind: "extension" as const, pluginId } } : {}),
        signal: entry.controller.signal,
        assertCurrent: assertAllowed,
      };
      const startedAt = Date.now();
      const audit = (outcome: { result?: unknown; errorCode?: string }) => {
        if (!write || !deps.audit) return;
        void deps.audit.append(
          buildSessionWriteAudit({
            pluginId,
            gen,
            capability: capabilityId,
            sourceServerId: handle.sourceServerId,
            input,
            ...outcome,
            ...(details ? { details } : {}),
            durationMs: Date.now() - startedAt,
          }),
        );
      };
      try {
        assertAllowed();
        const ctx = await handle.service.bindClient(binding);
        const result = await invoke(ctx, handle.service.control);
        assertAllowed();
        audit({ result });
        return result;
      } catch (error) {
        let failure: ExtensionError;
        try {
          assertAllowed();
          failure = toExtensionError(error, capabilityId);
        } catch (current) {
          failure = toExtensionError(current, capabilityId);
        }
        audit({ errorCode: failure.code });
        throw failure;
      } finally {
        unregister();
      }
    },
    abortPlugin(pluginId) {
      for (const entry of inFlight.get(pluginId) ?? []) entry.controller.abort();
    },
    abortAll() {
      for (const entries of inFlight.values()) {
        for (const entry of entries) entry.controller.abort();
      }
    },
  };
}
