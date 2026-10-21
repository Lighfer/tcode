/** 已缓存详情只读；缺失分支在原写锁内初始化，仍由 ensure 复查并发结果。 */
export async function readPluginDescriptionManifest<T>(
  input: {
    marketplace: string;
    storageRoot: string;
    withWriteLock?: <U>(write: () => Promise<U>) => Promise<U>;
  },
  read: (root: string, marketplace: string) => T | null,
  prepare: (input: { marketplace: string; storageRoot: string }) => Promise<unknown>,
): Promise<T | null> {
  const existing = read(input.storageRoot, input.marketplace);
  if (existing) return existing;
  const lock = input.withWriteLock ?? ((write) => write());
  await lock(() => prepare({ marketplace: input.marketplace, storageRoot: input.storageRoot }));
  return read(input.storageRoot, input.marketplace);
}
