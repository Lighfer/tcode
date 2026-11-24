import { randomUUID } from "node:crypto";
import { Emitter, type Event } from "@tcode/rpc";
import {
  ExtensionError,
  type ExtensionGrant,
  type ExtensionGrantState,
} from "@tcode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type {
  ExtensionGrantRequest,
  ExtensionGrantRequestAck,
} from "#src/extensions/grants/contract.js";

export interface GrantRequestRelay {
  readonly onRequests: Event<ExtensionGrantRequest>;
  request(pluginId: string): Promise<{ granted: ExtensionGrant[] }>;
  ack(ack: ExtensionGrantRequestAck): void;
  dispose(): void;
}

export function createGrantRequestRelay(deps: {
  state(pluginId: string): ExtensionGrantState | undefined;
  logger: Pick<ServiceLogger, "info">;
}): GrantRequestRelay {
  const pending = new Map<
    string,
    {
      requestId: string;
      promise: Promise<{ granted: ExtensionGrant[] }>;
      resolve(): void;
      reject(error: Error): void;
    }
  >();
  const current = (pluginId: string) => ({ granted: [...(deps.state(pluginId)?.granted ?? [])] });
  const failAll = (message: string) => {
    for (const entry of pending.values()) {
      entry.reject(new ExtensionError("host-unavailable", message));
    }
    pending.clear();
  };
  const requests = new Emitter<ExtensionGrantRequest>({
    onDidRemoveLastListener: () => failAll("no window is listening"),
  });
  let listeners = 0;
  const countedRequests: Event<ExtensionGrantRequest> = (listener) => {
    listeners += 1;
    const subscription = requests.event(listener);
    let disposed = false;
    return {
      dispose() {
        if (disposed) return;
        disposed = true;
        listeners -= 1;
        subscription.dispose();
      },
    };
  };

  return {
    onRequests: countedRequests,
    request(pluginId) {
      const state = deps.state(pluginId);
      if (!state || state.declared.length === 0 || state.status !== "needs-consent") {
        deps.logger.info(
          undefined,
          `grants.request plugin=${pluginId} dialog=no status=${state?.status ?? "none"}`,
        );
        return Promise.resolve(current(pluginId));
      }
      const existing = pending.get(pluginId);
      if (existing) return existing.promise;
      if (listeners === 0) {
        return Promise.reject(new ExtensionError("host-unavailable", "no window is listening"));
      }
      const requestId = randomUUID();
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<void>((done, fail) => {
        resolve = done;
        reject = fail;
      }).then(() => current(pluginId));
      pending.set(pluginId, { requestId, promise, resolve, reject });
      deps.logger.info(undefined, `grants.request plugin=${pluginId} dialog=yes`);
      requests.fire({ requestId, pluginId });
      return promise;
    },
    ack(ack) {
      for (const [pluginId, entry] of pending) {
        if (entry.requestId !== ack.requestId) continue;
        pending.delete(pluginId);
        deps.logger.info(
          undefined,
          `grants.request acked plugin=${pluginId} ok=${ack.ok} granted=${current(pluginId).granted.join(",") || "none"}`,
        );
        if (ack.ok) entry.resolve();
        else
          entry.reject(
            new ExtensionError("host-unavailable", ack.error ?? "the window could not ask"),
          );
        return;
      }
    },
    dispose() {
      failAll("extensions service disposed");
      requests.dispose();
    },
  };
}
