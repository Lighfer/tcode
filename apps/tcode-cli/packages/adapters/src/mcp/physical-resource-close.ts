interface CloseableResource {
  close(): Promise<void>;
}

/** 所有server关闭均真实结算后报告失败；成功项删除，失败项留原map供重试。 */
export async function closeMcpAdapterRecords<T>(
  records: Map<string, T>,
  invalidate: (name: string) => unknown,
  closeRecord: (name: string) => Promise<void>,
): Promise<void> {
  const snapshot = Array.from(records);
  for (const [name] of snapshot) invalidate(name);
  const results = await Promise.allSettled(
    snapshot.map(async ([name, record]) => {
      await closeRecord(name);
      if (records.get(name) === record) records.delete(name);
    }),
  );
  const failures = results.filter(
    (item): item is PromiseRejectedResult => item.status === "rejected",
  );
  if (failures.length)
    throw new AggregateError(
      failures.map((item) => item.reason),
      "MCP adapter 仍有未完成的资源关闭",
    );
}

/** 只缓存同一物理资源的成功释放事实；失败可重试，不保存业务会话或权限状态。 */
export function createMcpPhysicalResourceCloser() {
  const states = new WeakMap<
    object,
    {
      clientClosed: boolean;
      transportClosed: boolean;
      treeClosed: boolean;
      treeFailed?: boolean;
      flight?: Promise<void>;
    }
  >();
  return (
    client: CloseableResource | undefined,
    transport: CloseableResource | undefined,
    terminateTree: (retry: boolean) => Promise<void>,
  ): Promise<void> => {
    const key = transport ?? client;
    if (!key) return Promise.resolve();
    let state = states.get(key);
    if (!state)
      states.set(
        key,
        (state = { clientClosed: !client, transportClosed: !transport, treeClosed: false }),
      );
    if (state.flight) return state.flight;
    const current = state;
    const flight = (async () => {
      const failures: unknown[] = [];
      if (!current.treeClosed)
        try {
          await terminateTree(current.treeFailed === true);
          current.treeClosed = true;
        } catch (error) {
          // SDK close会清除ChildProcess；树清理失败必须先保留依赖，不能丢掉重试所有权。
          current.treeFailed = true;
          throw error;
        }
      if (!current.clientClosed)
        try {
          await client!.close();
          current.clientClosed = true;
        } catch (error) {
          failures.push(error);
        }
      if (!current.transportClosed)
        try {
          await transport!.close();
          current.transportClosed = true;
        } catch (error) {
          failures.push(error);
        }
      if (failures.length === 1) throw failures[0];
      if (failures.length > 1) throw new AggregateError(failures, "MCP 物理资源未能全部关闭");
    })();
    current.flight = flight;
    void flight.catch(() => {
      if (current.flight === flight) current.flight = undefined;
    });
    return flight;
  };
}

/** 展开 AggregateError 的内部原因：物理资源关闭的聚合错误本身只有一句笼统的话。 */
export function describeMcpCloseError(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return `${error.message}: ${error.errors.map(describeMcpCloseError).join("; ")}`;
  }
  return error instanceof Error ? error.message : String(error);
}
