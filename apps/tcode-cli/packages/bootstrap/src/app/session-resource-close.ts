import type { Logger } from "@tcode/contracts";

export interface SessionResourceCloseInput {
  beginShutdown: () => void;
  closeBrowserSession: () => Promise<void>;
  closeExecution?: () => Promise<void> | void;
  closeMcp?: () => Promise<void> | void;
  closeNodeReplBrowserBroker?: () => Promise<void> | void;
  closeProviderRuntime?: () => Promise<void> | void;
  closeModelTelemetry?: () => Promise<void> | void;
  closeSessionStore?: () => void;
  logger: Logger;
  timeoutMs?: number;
  /** 所属App已经成功释放的资源；失败项不能加入，供显式关闭重试使用。 */
  completed?: Set<string>;
}

/** 慢关闭只提供诊断；不能用超时结果替代资源的真实完成。 */
export async function closeNamedResources(
  resources: Array<[string, (() => Promise<void> | void) | undefined]>,
  logger: Logger,
  completed?: Set<string>,
): Promise<PromiseSettledResult<void>[]> {
  resources = resources.filter(([name]) => !completed?.has(name));
  const pending = new Set(resources.filter(([, close]) => close).map(([name]) => name));
  const slow = setTimeout(() => {
    if (pending.size)
      logger.warn("会话资源仍在关闭", {
        event: "session.resource_close.slow",
        pendingResources: [...pending],
        elapsedMs: 30_000,
      });
  }, 30_000);
  slow.unref();
  try {
    return await Promise.allSettled(
      resources.flatMap(([name, close]) =>
        close
          ? [
              Promise.resolve()
                .then(close)
                .then(() => {
                  completed?.add(name);
                })
                .catch((cause: unknown) => {
                  logger.warn("会话资源关闭失败", {
                    event: "session.resource_close.failed",
                    resource: name,
                    error: cause instanceof Error ? cause.message : String(cause),
                  });
                  throw new Error(
                    `${name}: ${cause instanceof Error ? cause.message : String(cause)}`,
                    { cause },
                  );
                })
                .finally(() => pending.delete(name)),
            ]
          : [],
      ),
    );
  } finally {
    clearTimeout(slow);
  }
}

export async function closeSessionResources(input: SessionResourceCloseInput): Promise<void> {
  const errors: unknown[] = [];
  try {
    // 第一拍先关闭 runtime admission；后续 execution cancel 只能收口状态，不能再唤醒模型。
    input.beginShutdown();
  } catch (error) {
    errors.push(error);
    input.logger.warn("运行时关闭准入失败", {
      error: error instanceof Error ? error.message : String(error),
      event: "session.shutdown_admission.failed",
    });
  }

  const resources: Array<[name: string, close: (() => Promise<void> | void) | undefined]> = [
    ["browser_session", input.closeBrowserSession],
    ["execution", input.closeExecution],
    ["mcp", input.closeMcp],
    ["node_repl_browser_broker", input.closeNodeReplBrowserBroker],
    ["provider_model_runtime", input.closeProviderRuntime],
    ["model_telemetry", input.closeModelTelemetry],
  ];

  // 独立资源并行释放；外部超时不能让仍在收尾的借用者碰到已关闭的 store。
  const completion = (async () => {
    const results = await closeNamedResources(resources, input.logger, input.completed);
    for (const result of results) if (result.status === "rejected") errors.push(result.reason);
    // 失败资源可能仍借用存储；只有所有依赖资源释放成功，才关闭owned store。
    if (errors.length === 0 && !input.completed?.has("session_store")) {
      try {
        input.closeSessionStore?.();
        input.completed?.add("session_store");
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length)
      throw new AggregateError(
        errors,
        `Session resources could not be safely released: ${errors.map((error) => (error instanceof Error ? error.message : String(error))).join("; ")}`,
      );
  })();
  return completion;
}
