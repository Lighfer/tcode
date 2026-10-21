import type { WindowUnreadProjection } from "@tcode/shared";

export type WindowUnreadSnapshot = number | WindowUnreadProjection;

/** IPC 数据逐层校验；主进程不记录无效载荷中的路径或其他内容。 */
export function parseWindowUnreadProjection(payload: unknown): WindowUnreadSnapshot | null {
  if (typeof payload === "number")
    return Number.isSafeInteger(payload) && payload >= 0 ? payload : null;
  if (
    !payload ||
    typeof payload !== "object" ||
    !Array.isArray((payload as WindowUnreadProjection).sources)
  )
    return null;
  const sources = (payload as WindowUnreadProjection).sources;
  if (sources.length > 1024) return null;
  const sourceKeys = new Set<string>();
  let totalKeys = 0;
  for (const source of sources) {
    if (
      !source ||
      typeof source !== "object" ||
      typeof source.sourceKey !== "string" ||
      !source.sourceKey ||
      source.sourceKey.length > 4096 ||
      sourceKeys.has(source.sourceKey) ||
      !Number.isSafeInteger(source.snapshotVersion) ||
      source.snapshotVersion < 0 ||
      !Array.isArray(source.taskKeys)
    )
      return null;
    sourceKeys.add(source.sourceKey);
    totalKeys += source.taskKeys.length;
    if (
      totalKeys > 200_000 ||
      source.taskKeys.some((key) => typeof key !== "string" || !key || key.length > 16_384)
    )
      return null;
  }
  return {
    sources: sources.map((source) => ({
      sourceKey: source.sourceKey,
      snapshotVersion: source.snapshotVersion,
      taskKeys: [...new Set(source.taskKeys)],
    })),
  };
}

/**
 * 同一所属 Host 提供完整投影，选择读取顺序最新的一份，避免旧窗口把已读任务重新点亮。
 * 不同来源再按完整身份取并集，既保留各窗口独有远端，也不会重复计算本机任务。
 */
export function countWindowUnreadProjections(
  windows: ReadonlyMap<number, WindowUnreadSnapshot>,
  sources = new Map<string, WindowUnreadProjection["sources"][number]>(),
): number {
  const connectedSources = new Set<string>();
  let legacyCount = 0;
  for (const snapshot of windows.values()) {
    if (typeof snapshot === "number") {
      legacyCount += snapshot;
      continue;
    }
    for (const source of snapshot.sources) {
      connectedSources.add(source.sourceKey);
      const previous = sources.get(source.sourceKey);
      if (!previous || previous.snapshotVersion < source.snapshotVersion)
        sources.set(source.sourceKey, source);
    }
  }
  // 关闭较新窗口不能退回另一窗口的旧未读投影；最后一个关联窗口离开后才回收来源缓存。
  for (const key of sources.keys()) if (!connectedSources.has(key)) sources.delete(key);
  const keys = new Set<string>();
  for (const source of sources.values())
    for (const key of source.taskKeys) keys.add(JSON.stringify([source.sourceKey, key]));
  // 兼容旧数量调用者；当前项目树调用路径始终发布身份集合。
  return keys.size + legacyCount;
}
