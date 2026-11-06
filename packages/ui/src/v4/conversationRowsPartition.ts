import type {
  ConversationRow,
  ConversationDelta,
  ConversationRowsPartition,
} from "@tcode/shared/tcode-protocol-v4";

/**
 * rows.window 的「冻结历史 + 尾轮」分区缓存（类型见 ConversationRowsPartition，
 * spec：conversationStreamingHistory.spec.md）。
 *
 * 为什么需要它：流式帧只改最后一轮，但 rows 每帧都是新数组，消费方只能逐行比较才知道历史没变，
 * 每帧成本随历史长度线性增长。分区让历史段在只改尾轮的帧之间保持同一个数组引用，
 * 消费方按引用缓存历史派生，每帧只算尾轮。
 *
 * 分区是 rows 的纯派生缓存，以 window 数组身份为键：读取方拿到的永远是与当前 rows 对应的分区，
 * 不是第二份消息状态。
 */
const EMPTY_ROWS_PARTITION: ConversationRowsPartition = { history: [], tail: [] };
const rowsPartitions = new WeakMap<readonly ConversationRow[], ConversationRowsPartition>();

export function getConversationRowsPartition(
  rows: readonly ConversationRow[],
): ConversationRowsPartition {
  let partition = rowsPartitions.get(rows);
  if (!partition) {
    partition = splitConversationRows(rows);
    rowsPartitions.set(rows, partition);
  }
  return partition;
}

/**
 * 按行扫描的派生在分区上的通用缓存（spec：conversationStreamingHistory.spec.md）。
 *
 * 为什么需要它：按行扫描的派生要做到流式帧常数开销，都要把历史段结果按 history 数组引用缓存、
 * 每帧只算尾段，再由消费方合并两段。这里只收拢“按行数组缓存”的 get/compute/set 样板；
 * 合并方式（求或、取最新、排序二分、建索引）各不相同，留在各自的消费方。
 * 它只用于去重，不能阻止新增的派生直接遍历整窗而退回 O(N)。
 *
 * `fn` 必须只依赖传入的行（协议行不可变），结果按数组引用缓存：history 在流式帧之间引用不变，
 * 因此只在历史变化时重算；同一帧内多次读取同一个尾段也只算一次。WeakMap 不延长数组寿命。
 */
export function memoizeByRows<T>(
  fn: (rows: readonly ConversationRow[]) => T,
): (rows: readonly ConversationRow[]) => T {
  const results = new WeakMap<readonly ConversationRow[], T>();
  return (rows) => {
    if (!results.has(rows)) results.set(rows, fn(rows));
    return results.get(rows) as T;
  };
}

/**
 * 应用 delta 帧后调用。帧只改尾轮时沿用上一份 history 数组，成本 O(delta + 尾轮)；
 * 其余情况（新轮开始、旧行更新、rewind 到历史）不登记，由首次读取时整窗重建。
 * 判定依赖 window 按 rowId 升序：rowId ≥ 尾轮首行即在尾轮内。
 */
export function advanceConversationRowsPartition(
  previousRows: readonly ConversationRow[],
  nextRows: readonly ConversationRow[],
  deltas: readonly ConversationDelta[],
): void {
  if (nextRows === previousRows) return;
  const previous = rowsPartitions.get(previousRows);
  const tailStartRowId = previous?.tail[0]?.rowId;
  if (!previous || tailStartRowId === undefined) return;
  const isTailTurn = (turnId: string) => previous.tail.some((row) => row.turnId === turnId);
  for (const delta of deltas) {
    switch (delta.op) {
      case "row.appended":
        if (!isTailTurn(delta.row.turnId)) return;
        break;
      case "row.upserted":
        if (delta.row.rowId < tailStartRowId || !isTailTurn(delta.row.turnId)) return;
        break;
      case "row.delta":
        if (delta.rowId < tailStartRowId) return;
        break;
      case "row.removed":
        if (delta.fromRowId <= tailStartRowId) return;
        break;
      default:
        // state / pluginUi / workflowRun delta 不改 rows。
        break;
    }
  }
  rowsPartitions.set(nextRows, {
    history: previous.history,
    tail: nextRows.slice(previous.history.length),
  });
}

/**
 * 尾轮起点 = 最后一行所在轮的首行。若尾段内某一轮在更早位置也出现过，起点前移到那里，
 * 直到两段轮次不相交；按轮分组的派生因此可以分段计算再拼接。O(N)，只在历史变化时执行。
 */
function splitConversationRows(rows: readonly ConversationRow[]): ConversationRowsPartition {
  const last = rows.at(-1);
  if (!last) return EMPTY_ROWS_PARTITION;
  const firstIndexByTurnId = new Map<string, number>();
  rows.forEach((row, index) => {
    if (!firstIndexByTurnId.has(row.turnId)) firstIndexByTurnId.set(row.turnId, index);
  });
  let start = firstIndexByTurnId.get(last.turnId)!;
  let checkedFrom = rows.length;
  while (start < checkedFrom) {
    let nextStart = start;
    for (let index = start; index < checkedFrom; index += 1) {
      nextStart = Math.min(nextStart, firstIndexByTurnId.get(rows[index]!.turnId)!);
    }
    checkedFrom = start;
    start = nextStart;
  }
  return { history: rows.slice(0, start), tail: rows.slice(start) };
}
