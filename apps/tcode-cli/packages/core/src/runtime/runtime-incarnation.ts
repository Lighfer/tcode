let creationOrdinal = 0;

/** 当前进程内一次性物理实例身份；只标识事件来源，不保存会话业务状态。 */
export function createRuntimeIncarnation(): Readonly<{ id: string; creationOrdinal: number }> {
  return Object.freeze({ id: crypto.randomUUID(), creationOrdinal: ++creationOrdinal });
}
