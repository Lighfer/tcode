import type { ExecutableToolCall } from "../types.js";
import { isRecord } from "./utils.js";

/**
 * 动态工作流 run 的展示名兜底链：Workflows 分区的题名、完成通知的标题与 `<description>`、
 * 通知行与完成卡的运行名都由它给出（`originMeta.title` 即这里的返回值，界面不再本地化）。
 *
 * 取值顺序：
 * `input.description` → 快照的 `description` → 快照的 `name` → 输出的 `name` → `input.name`
 * → `input.saved.name` → `input.scriptPath` → `taskId`（≡ runId）。
 *
 * `input.saved.name` 这一环对应 CreateWorkflow 契约里「`name` 缺省取保存工作流的名字」：
 * 按名称运行已保存工作流时模型通常不再传 `name`，而这里读到的 `toolCall.input` 是模型发出的
 * 原始入参（归一化后的入参只交给 handler），缺了这一环就会一路落到 `taskId`，
 * 通知行与完成卡于是把运行编号当成题名展示。
 *
 * 最后一环 `taskId` 是兜底：界面约定题名等于 workId 时视同「无名」。
 */
export function workflowTaskSubject(
  toolCall: Pick<ExecutableToolCall, "input">,
  taskId: string,
  snapshot: object | undefined,
  output: Record<string, unknown> | undefined,
): string {
  const input = isRecord(toolCall.input) ? toolCall.input : {};

  return (
    readString(input, "description") ??
    readSnapshotString(snapshot, "description") ??
    readSnapshotString(snapshot, "name") ??
    readString(output, "name") ??
    readString(input, "name") ??
    readSavedWorkflowName(input) ??
    readString(input, "scriptPath") ??
    taskId
  );
}

/** 按名称运行的已保存工作流：模型面入参 `saved: { name, args?, scope? }` 里的名字。 */
function readSavedWorkflowName(input: Record<string, unknown>): string | undefined {
  const saved = input.saved;
  if (!isRecord(saved)) return undefined;

  const name = readString(saved, "name")?.trim();
  return name === undefined || name.length === 0 ? undefined : name;
}

function readString(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" ? value : undefined;
}

/** 快照是跨包契约的联合类型，只有部分分支带 `description` / `name`，先判键再取值。 */
function readSnapshotString(snapshot: object | undefined, key: string): string | undefined {
  if (snapshot === undefined || !(key in snapshot)) return undefined;

  const value = (snapshot as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}
