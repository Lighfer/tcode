import type { ResourceUsageCategory, ResourceUsageProcess } from "@tcode/shared";

/** 四组固定顺序：基础服务 / 任务进程 / 内置插件 / 社区插件 */
export const RESOURCE_USAGE_CATEGORY_ORDER: readonly ResourceUsageCategory[] = [
  "base",
  "task",
  "builtin-plugin",
  "community-plugin",
];

export interface ResourceUsageGroupView {
  category: ResourceUsageCategory;
  processCount: number;
  cpuPercent: number;
  memoryBytes: number;
  /** 组内是否有指标尚未采到的进程 */
  hasUnsampled: boolean;
  /** 按 CPU 降序、内存降序、pid 升序 */
  processes: ResourceUsageProcess[];
}

export function groupResourceUsage(
  processes: readonly ResourceUsageProcess[],
): ResourceUsageGroupView[] {
  return RESOURCE_USAGE_CATEGORY_ORDER.map((category) => {
    const members = processes
      .filter((process) => process.category === category)
      .sort(
        (left, right) =>
          right.cpuPercent - left.cpuPercent ||
          right.memoryBytes - left.memoryBytes ||
          left.pid - right.pid,
      );
    return {
      category,
      processCount: members.length,
      cpuPercent: roundPercent(members.reduce((sum, process) => sum + process.cpuPercent, 0)),
      memoryBytes: members.reduce((sum, process) => sum + process.memoryBytes, 0),
      hasUnsampled: members.some((process) => !process.sampled),
      processes: members,
    };
  });
}

/** 资源管理器「MCP 会话占用」中的一行。 */
export type McpSessionUsageRow =
  | { kind: "session"; sessionId: string; processCount: number; memoryBytes: number }
  /** 被多个会话共享的进程（workspace 隔离的 MCP 连接），不拆分到单个会话 */
  | { kind: "shared"; sessionCount: number; processCount: number; memoryBytes: number }
  /** CLI 已回报、但当前没有任何会话持有的进程（等待回收或刚启动） */
  | { kind: "unowned"; processCount: number; memoryBytes: number };

export interface McpSessionUsageSummary {
  totalProcessCount: number;
  totalMemoryBytes: number;
  /** 持有 MCP 进程的不同会话数量（含共享进程涉及的会话） */
  sessionCount: number;
  rows: McpSessionUsageRow[];
}

/**
 * 按持有会话汇总 MCP 进程数与内存。
 *
 * 只统计 CLI 回报了会话归属的进程（`mcpSessionIds` 已定义）：旧版 CLI 未回报的进程无法判断归属，
 * 不能混入，也不能当作"无会话持有"。没有任何进程回报时返回 null，界面不显示这一区块。
 * 排序：单会话行按内存降序、会话标识升序；共享与无会话持有两行固定排在最后。
 */
export function summarizeMcpSessionUsage(
  processes: readonly ResourceUsageProcess[],
): McpSessionUsageSummary | null {
  const bySession = new Map<string, { processCount: number; memoryBytes: number }>();
  const sessionIds = new Set<string>();
  const shared = { processCount: 0, memoryBytes: 0, sessionIds: new Set<string>() };
  const unowned = { processCount: 0, memoryBytes: 0 };
  let totalProcessCount = 0;
  let totalMemoryBytes = 0;

  for (const process of processes) {
    const ids = process.mcpSessionIds;
    if (ids === undefined) continue;

    totalProcessCount += 1;
    totalMemoryBytes += process.memoryBytes;

    if (ids.length === 0) {
      unowned.processCount += 1;
      unowned.memoryBytes += process.memoryBytes;
      continue;
    }

    for (const id of ids) sessionIds.add(id);

    if (ids.length > 1) {
      shared.processCount += 1;
      shared.memoryBytes += process.memoryBytes;
      for (const id of ids) shared.sessionIds.add(id);
      continue;
    }

    const sessionId = ids[0]!;
    const current = bySession.get(sessionId) ?? { processCount: 0, memoryBytes: 0 };
    current.processCount += 1;
    current.memoryBytes += process.memoryBytes;
    bySession.set(sessionId, current);
  }

  if (totalProcessCount === 0) return null;

  const rows: McpSessionUsageRow[] = [...bySession.entries()]
    .sort(
      ([leftId, left], [rightId, right]) =>
        right.memoryBytes - left.memoryBytes || leftId.localeCompare(rightId),
    )
    .map(([sessionId, usage]) => ({ kind: "session" as const, sessionId, ...usage }));

  if (shared.processCount > 0) {
    rows.push({
      kind: "shared",
      sessionCount: shared.sessionIds.size,
      processCount: shared.processCount,
      memoryBytes: shared.memoryBytes,
    });
  }

  if (unowned.processCount > 0) {
    rows.push({ kind: "unowned", ...unowned });
  }

  return { totalProcessCount, totalMemoryBytes, sessionCount: sessionIds.size, rows };
}

export function roundPercent(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : 0;
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
}

export function formatPercent(value: number): string {
  return `${roundPercent(value).toFixed(1)}%`;
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const digits = unitIndex === 0 ? 0 : value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${BYTE_UNITS[unitIndex]}`;
}
