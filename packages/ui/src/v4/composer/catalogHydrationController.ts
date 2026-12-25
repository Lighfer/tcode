export type CatalogHydrationStatus = "loading" | "ready" | "error";

export interface CatalogHydrationControllerOptions {
  readVersion(workspaceKey: string): number;
  logger?: {
    info?(message: string, fields?: Record<string, unknown>): void;
    warn?(message: string, fields?: Record<string, unknown>): void;
  };
}

export interface CatalogHydrationFlightInput<T> {
  workspaceKey: string;
  version: number;
  hydrate(): Promise<T>;
  apply(result: T): void;
  setStatus(status: CatalogHydrationStatus): void;
  onError?(error: unknown): void;
}

/**
 * 按 workspace 维护目录水合单飞。同一代共享在飞 Promise；代际递增后仍允许另起新代，
 * 旧代结果和错误只在仍属当前代时写回，避免作废后的旧目录覆盖新目录。
 */
export function createCatalogHydrationController<T>(options: CatalogHydrationControllerOptions): {
  hasCurrentFlight(workspaceKey: string, version: number): boolean;
  start(input: CatalogHydrationFlightInput<T>): Promise<void>;
} {
  type Caller = Pick<CatalogHydrationFlightInput<T>, "apply" | "setStatus" | "onError">;
  type Outcome = { ok: true; value: T } | { ok: false; error: unknown };
  type Entry = {
    version: number;
    promise: Promise<void>;
    callers: Caller[];
    settled: boolean;
    outcome?: Outcome;
    stale?: boolean;
  };
  const flights = new Map<string, Entry>();

  const notifyStatus = (caller: Caller, status: CatalogHydrationStatus): void => {
    try {
      caller.setStatus(status);
    } catch (error) {
      options.logger?.warn?.(`[v4-workspace-catalog] 调用者目录水合状态回调失败: ${String(error)}`);
    }
  };

  const deliver = (caller: Caller, settled: Outcome): void => {
    try {
      if (settled.ok) {
        try {
          caller.apply(settled.value);
        } catch (error) {
          options.logger?.warn?.(
            `[v4-workspace-catalog] 调用者应用目录水合结果失败: ${String(error)}`,
          );
          notifyStatus(caller, "error");
          return;
        }
        notifyStatus(caller, "ready");
      } else {
        try {
          caller.onError?.(settled.error);
        } catch (error) {
          options.logger?.warn?.(
            `[v4-workspace-catalog] 调用者处理目录水合错误失败: ${String(error)}`,
          );
        }
        notifyStatus(caller, "error");
      }
    } catch (error) {
      // 单个调用者回调抛错不得阻断同代其他调用者收到终态，也不能让共享 Promise 拒绝。
      options.logger?.warn?.(`[v4-workspace-catalog] 调用者目录水合回调失败: ${String(error)}`);
    }
  };

  return {
    hasCurrentFlight(workspaceKey, version) {
      return flights.get(workspaceKey)?.version === version;
    },
    start(input) {
      const caller: Caller = {
        apply: input.apply,
        setStatus: input.setStatus,
        onError: input.onError,
      };
      const existing = flights.get(input.workspaceKey);
      if (existing?.version === input.version) {
        if (existing.settled) {
          if (existing.outcome) deliver(caller, existing.outcome);
          else if (existing.stale) notifyStatus(caller, "error");
          return existing.promise;
        }
        notifyStatus(caller, "loading");
        existing.callers.push(caller);
        return existing.promise;
      }
      notifyStatus(caller, "loading");
      const flightVersion = input.version;
      const isCurrentGeneration = () => options.readVersion(input.workspaceKey) === flightVersion;
      const entry: Entry = {
        version: flightVersion,
        callers: [caller],
        promise: Promise.resolve(),
        settled: false,
      };
      let hydratePromise: Promise<T>;
      try {
        hydratePromise = Promise.resolve(input.hydrate());
      } catch (error) {
        hydratePromise = Promise.reject(error);
      }
      const outcome: Promise<Outcome> = hydratePromise.then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => {
          options.logger?.warn?.(`[v4-workspace-catalog] workspace 目录水合失败: ${String(error)}`);
          return { ok: false as const, error };
        },
      );
      entry.promise = outcome
        .then((settled) => {
          if (!isCurrentGeneration()) {
            entry.settled = true;
            entry.stale = true;
            if (settled.ok) {
              options.logger?.info?.("[v4-workspace-catalog] 目录已作废，丢弃旧代读取结果", {
                flightVersion,
                workspaceKey: input.workspaceKey,
              });
            }
            return;
          }
          entry.settled = true;
          entry.outcome = settled;
          for (const caller of entry.callers) {
            deliver(caller, settled);
          }
        })
        .finally(() => {
          if (flights.get(input.workspaceKey) === entry) flights.delete(input.workspaceKey);
        });
      flights.set(input.workspaceKey, entry);
      return entry.promise;
    },
  };
}
