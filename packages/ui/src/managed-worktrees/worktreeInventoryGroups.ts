import type { ManagedWorktreeInventoryEntry } from "./contract.js";

export const ALL_WORKTREE_PROJECTS = "__all__";
export const UNASSIGNED_WORKTREE_PROJECT = "__unassigned__";

export interface WorktreeGroup {
  key: string;
  name: string;
  entries: ManagedWorktreeInventoryEntry[];
}

/** 按项目分组，"未关联项目"在最后；组内按创建时间从新到旧。 */
export function groupWorktreeEntries(
  entries: readonly ManagedWorktreeInventoryEntry[],
  unassignedName: string,
): WorktreeGroup[] {
  const groups = new Map<string, WorktreeGroup>();
  for (const entry of entries) {
    const key = entry.project?.id ?? UNASSIGNED_WORKTREE_PROJECT;
    const group = groups.get(key) ?? {
      key,
      name: entry.project?.name ?? unassignedName,
      entries: [],
    };
    group.entries.push(entry);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.entries.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0));
  }
  return [...groups.values()].sort((left, right) => {
    if (left.key === UNASSIGNED_WORKTREE_PROJECT) return 1;
    if (right.key === UNASSIGNED_WORKTREE_PROJECT) return -1;
    return left.name.localeCompare(right.name);
  });
}

/** 合计只在可见条目都已算出占用空间后显示；缺失与删除中的条目不计算、不计入。 */
export function sumWorktreeUsage(
  entries: readonly ManagedWorktreeInventoryEntry[],
  usage: ReadonlyMap<string, { bytes: number } | null>,
): number | null {
  let total = 0;
  for (const entry of entries) {
    if (entry.state === "missing" || entry.removal?.status === "removing") continue;
    if (!usage.has(entry.path)) return null;
    total += usage.get(entry.path)?.bytes ?? 0;
  }
  return total;
}
