import type { ModelUsage } from "@tcode/contracts";
import { formatTaskNotification } from "../runtime-task/notification.js";

/**
 * parked：后台子代理 parked 时的中间通知，不是这次运行的终态（07-subagent.md「子代理自己的后台工作」）。
 * 崩溃后的对账按 `<status>` 区分中间通知和终态通知。
 */
export type LocalAgentTaskNotificationStatus = "completed" | "failed" | "stopped" | "parked";

export interface LocalAgentTaskNotificationInput {
  agentId: string;
  agentType: string;
  description: string;
  error?: string;
  outputFile: string;
  parentToolCallId: string;
  result?: string;
  status: LocalAgentTaskNotificationStatus;
  totalDurationMs?: number;
  totalTokens?: number;
  totalToolUseCount?: number;
  usage?: ModelUsage;
}

export function formatLocalAgentTaskNotification(input: LocalAgentTaskNotificationInput): string {
  return formatTaskNotification({
    agentId: input.agentId,
    description: input.description,
    error: input.error,
    outputFile: input.outputFile,
    result: input.result,
    status: input.status,
    subagentType: input.agentType,
    summary: formatLocalAgentNotificationSummary(input),
    taskId: input.agentId,
    taskType: "local_agent",
    toolUseId: input.parentToolCallId,
    // completed 与 parked（中间通知，统计到此为止）带 <usage>；failed / stopped 不带。
    usage:
      input.status === "completed" || input.status === "parked"
        ? {
            durationMs: input.totalDurationMs,
            modelUsage: input.usage,
            toolUseCount: input.totalToolUseCount,
            totalTokens: input.totalTokens,
          }
        : undefined,
  });
}

function formatLocalAgentNotificationSummary(
  input: Pick<LocalAgentTaskNotificationInput, "agentType" | "description" | "error" | "status">,
): string {
  const summary = `Agent ${input.agentType} task "${input.description}" ${input.status}.`;
  const error = input.status === "failed" && input.error?.trim() ? input.error : undefined;
  // 失败 summary 是 Agent 卡“子智能体输出”的来源，必须保留原前缀并
  // 直接追加与 <error> 相同的失败原因；completed/stopped 文案保持不变。
  return error ? `${summary} ${error}` : summary;
}
