/** 会话租约只取消自己的等待和调用，物理连接的取消权保留在连接池。 */
export function createLeaseCancellation(isPoolClosed: () => boolean) {
  const shutdown = new AbortController();
  const assertOpen = () => {
    if (shutdown.signal.aborted || isPoolClosed()) throw new Error("MCP 会话租约已关闭");
  };
  const callerSignal = (signal?: AbortSignal) =>
    signal ? AbortSignal.any([shutdown.signal, signal]) : shutdown.signal;
  return {
    assertOpen,
    callerSignal,
    close() {
      shutdown.abort(new Error("MCP 会话租约已关闭"));
    },
    /** 等待取消不代表共享工作已结束；释放本次监听器，物理连接继续由连接池管理。 */
    async wait<T>(work: Promise<T>, signal = shutdown.signal): Promise<T> {
      // 已启动的共享工作仍需接收 rejection，避免先取消时出现未处理的异常。
      const settled = work.then((value) => value);
      let abort: (() => void) | undefined;
      try {
        return await Promise.race([
          settled,
          new Promise<never>((_, reject) => {
            abort = () => reject(signal.reason);
            if (signal.aborted) abort();
            else signal.addEventListener("abort", abort, { once: true });
          }),
        ]).then((value) => {
          signal.throwIfAborted();
          return value;
        });
      } finally {
        if (abort) signal.removeEventListener("abort", abort);
      }
    },
  };
}
