/** 支持单层事务回滚的 Map，供 ProductProjection 的原子事件路径共享大侧表。 */
export class TransactionalMap<K, V> extends Map<K, V> {
  #firstWrites: Map<K, { existed: boolean; value: V | undefined }> | null = null;
  #startState: Map<K, V> | null = null;

  constructor(entries?: Iterable<readonly [K, V]> | null) {
    // 不把 entries 交给 super：Map 构造函数会调用被覆盖的 set，而那时私有字段还没初始化。
    super();
    if (entries) for (const [key, value] of entries) super.set(key, value);
  }

  beginTransaction(): void {
    if (this.#firstWrites !== null) throw new Error("TransactionalMap: transaction already open");
    this.#firstWrites = new Map();
    this.#startState = null;
  }

  commitTransaction(): void {
    this.#firstWrites = null;
    this.#startState = null;
  }

  rollbackTransaction(): void {
    const firstWrites = this.#firstWrites;
    const startState = this.#startState;
    this.#firstWrites = null;
    this.#startState = null;
    if (startState !== null) {
      super.clear();
      for (const [key, value] of startState) super.set(key, value);
      return;
    }
    if (firstWrites === null) return;
    for (const [key, write] of firstWrites) {
      if (write.existed) super.set(key, write.value as V);
      else super.delete(key);
    }
  }

  override set(key: K, value: V): this {
    const firstWrites = this.#firstWrites;
    if (firstWrites !== null && this.#startState === null && !firstWrites.has(key)) {
      firstWrites.set(key, { existed: super.has(key), value: super.get(key) });
    }
    return super.set(key, value);
  }

  override delete(key: K): boolean {
    const firstWrites = this.#firstWrites;
    if (firstWrites !== null && this.#startState === null && super.has(key)) {
      if (firstWrites.get(key)?.existed !== false) this.#saveStartState(firstWrites);
    }
    return super.delete(key);
  }

  override clear(): void {
    const firstWrites = this.#firstWrites;
    if (firstWrites !== null && this.#startState === null && super.size > 0) {
      this.#saveStartState(firstWrites);
    }
    super.clear();
  }

  #saveStartState(firstWrites: ReadonlyMap<K, { existed: boolean; value: V | undefined }>): void {
    const start = new Map<K, V>(this);
    for (const [key, write] of firstWrites) {
      if (write.existed) start.set(key, write.value as V);
      else start.delete(key);
    }
    this.#startState = start;
  }
}

export function settleTransactions(
  transactions: readonly TransactionalMap<unknown, unknown>[],
  accepted: boolean,
  failure: { error: unknown } | null,
): void {
  const errors: unknown[] = [];
  for (const map of transactions) {
    try {
      if (accepted) map.commitTransaction();
      else map.rollbackTransaction();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 0) return;
  if (failure) errors.push(failure.error);
  throw new AggregateError(errors, "ProductProjection atomic event settle failed");
}

export function shareForTransaction<K, V>(
  map: Map<K, V>,
  transactions: TransactionalMap<unknown, unknown>[],
): Map<K, V> {
  if (!(map instanceof TransactionalMap)) return new TransactionalMap(map);
  map.beginTransaction();
  transactions.push(map as TransactionalMap<unknown, unknown>);
  return map;
}
