import type { TerminalEntry, TerminalRemovalResult } from "../api/types.js";

export const DEFAULT_OFFLINE_DAYS = 30;
/** 与 Hub 清理接口接受的上限一致。 */
export const MAX_OFFLINE_DAYS = 3650;

const DAYS_PATTERN = /^\d+$/u;

/** 从已选终端中拆出可删除的离线终端；在线终端会被它的下一次心跳重新登记，因此跳过并计数。 */
export function splitRemovable(
  terminals: readonly Pick<TerminalEntry, "id" | "online">[],
  selectedIds: readonly string[],
): { removableIds: string[]; skippedOnline: number } {
  const selected = new Set(selectedIds);
  const removableIds: string[] = [];
  let skippedOnline = 0;
  for (const terminal of terminals) {
    if (!selected.has(terminal.id)) continue;
    if (terminal.online) skippedOnline += 1;
    else removableIds.push(terminal.id);
  }
  return { removableIds, skippedOnline };
}

/** 清理天数输入：只接受 1 到 3650 的整数；空、小数、负数与其他写法都返回 null。 */
export function parseOfflineDays(text: string): number | null {
  const trimmed = text.trim();
  if (!DAYS_PATTERN.test(trimmed)) return null;
  const days = Number(trimmed);
  return days >= 1 && days <= MAX_OFFLINE_DAYS ? days : null;
}

/** 删除结果的一句话描述：终端数，以及一并删除的用量明细与消息送达记录（为 0 的不写）。 */
export function describeRemoval(result: TerminalRemovalResult): string {
  const related = [
    result.usageRecords > 0 ? `${result.usageRecords} 条用量明细` : null,
    result.deliveries > 0 ? `${result.deliveries} 条消息送达记录` : null,
  ].filter((part) => part !== null);
  const head = `${result.terminals} 台终端`;
  return related.length > 0 ? `${head}，连同 ${related.join("与 ")}` : head;
}
