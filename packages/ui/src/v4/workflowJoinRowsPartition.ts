import type { ConversationRow, ConversationRowsPartition } from "@tcode/shared/tcode-protocol-v4";
import {
  isCreateWorkflowToolCall,
  isAmendWorkflowToolCall,
  isFillWorkflowHoleToolCall,
} from "@/lib/workflowToolNames.js";
import { memoizeByRows } from "./conversationRowsPartition.js";

const workflowJoinToolRowVerdicts = new WeakMap<ConversationRow, boolean>();

function isWorkflowJoinToolRow(row: Extract<ConversationRow, { kind: "toolCall" }>): boolean {
  const cached = workflowJoinToolRowVerdicts.get(row);
  if (cached !== undefined) return cached;
  const verdict =
    row.display?.kind === "create_workflow" ||
    isCreateWorkflowToolCall(row) ||
    isAmendWorkflowToolCall(row) ||
    isFillWorkflowHoleToolCall(row) ||
    row.toolName === "SaveWorkflow";
  workflowJoinToolRowVerdicts.set(row, verdict);
  return verdict;
}

/** 普通消息帧不影响 Workflow 联接；保留相关原始行，由调用方浅比较后复用依赖。 */
export function selectWorkflowJoinRows(
  rows: readonly ConversationRow[] | undefined,
): ConversationRow[] {
  return (rows ?? []).filter((row) => {
    if (row.kind === "turnHeader" || row.kind === "userInput")
      return row.workflowLaunch !== undefined;
    return row.kind === "toolCall" && isWorkflowJoinToolRow(row);
  });
}

const workflowJoinRowsByRows = memoizeByRows(selectWorkflowJoinRows);

/**
 * 与 selectWorkflowJoinRows(history ++ tail) 结果相同；历史段结果按引用缓存，每帧只过滤尾轮。
 * 尾轮没有相关行时直接返回历史段数组，调用方的浅比较也不必逐项比较。
 */
export function selectWorkflowJoinRowsInPartition(
  partition: ConversationRowsPartition | null,
): ConversationRow[] {
  if (!partition) return [];
  const history = workflowJoinRowsByRows(partition.history);
  const tail = workflowJoinRowsByRows(partition.tail);
  return tail.length === 0 ? history : [...history, ...tail];
}
