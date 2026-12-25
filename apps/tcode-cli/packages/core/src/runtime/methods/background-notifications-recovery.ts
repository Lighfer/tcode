import {
  createSessionId,
  STREAM_RECOVERY_DISCARDED_ERROR_NAME,
  type MessageWithParts,
  type SessionId,
} from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { formatLocalAgentTaskNotification } from "../../subagent/completion-notification.js";
import { readLegacySubagentRunMetadata } from "../../subagent/runner.js";

const SUBAGENT_DISPATCH_TOOL_NAMES = new Set(["Agent", "Task"]);
const BACKGROUND_LAUNCH_ACK_PREFIX = "Async agent launched successfully.";
const PREVIOUS_RUNTIME_EXIT_REASON = "the TCode runtime process exited before it finished";
// 只认 `<task-notification>` 块里的 task-id：无进展提醒（`<background-agent-stall>`）也带同一个
// task-id，但它不是终态通知，不能让崩溃前收到过提醒的 Agent 被当成「已通知」。
const TASK_NOTIFICATION_ID_PATTERN =
  /<task-notification>(?:(?!<\/task-notification>)[\s\S])*?<task-id>([^<]+)<\/task-id>/g;

/**
 * 上一代 runtime 进程退出时仍在后台运行、且没有交回结果的 Agent，汇总成给模型的提醒正文。
 */
export async function collectPreviousRuntimeAgentInterruptions(
  this: AgentRuntimeInternal,
  messages: readonly MessageWithParts[],
  runtimeStartedAt: number = performance.timeOrigin,
): Promise<string | undefined> {
  if (!this.sessionStore) return undefined;
  // taskId → 最近一条通知（含本对账自己落盘的提醒）的写入时间。
  const lastNotifiedAt = new Map<string, number>();
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type !== "text") continue;
      for (const match of part.text.matchAll(TASK_NOTIFICATION_ID_PATTERN)) {
        const taskId = match[1]?.trim();
        if (!taskId) continue;
        lastNotifiedAt.set(
          taskId,
          Math.max(lastNotifiedAt.get(taskId) ?? 0, message.info.time.created),
        );
      }
    }
  }

  const notifications: string[] = [];
  for (const message of messages) {
    if (message.info.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type !== "tool" || !SUBAGENT_DISPATCH_TOOL_NAMES.has(part.tool)) continue;
      if (part.state.status !== "completed") continue;
      const output = part.state.output;
      if (typeof output !== "string" || !output.startsWith(BACKGROUND_LAUNCH_ACK_PREFIX)) continue;
      const agentId = output.match(/(?:^|\n)agentId:\s*([^\s(]+)/)?.[1];
      if (!agentId || part.state.time.start >= runtimeStartedAt) continue;
      if (this.runtimeTaskRegistry.get(agentId)) continue;
      // 取到行尾：Windows 的用户目录可能带空格。
      const outputFile = output.match(/(?:^|\n)output_file:[ \t]*([^\r\n]+)/)?.[1]?.trim();
      const run = await readLegacySubagentRunMetadata({
        agentId,
        outputFile,
        outputRootDir: this.config.subagents?.outputRootDir,
        parentSessionId: this.sessionId,
      });
      // 已通知过：通知晚于最近一次恢复（没有恢复记录时任何通知都算）。
      const notifiedAt = lastNotifiedAt.get(agentId);
      if (
        notifiedAt !== undefined &&
        (run?.resumedAt === undefined || notifiedAt >= run.resumedAt)
      ) {
        continue;
      }
      if (run !== undefined && run.status !== "running") continue;
      const metadata = { ...part.metadata, ...part.state.metadata } as Record<string, unknown>;
      const childSessionId =
        typeof metadata.childSessionId === "string"
          ? metadata.childSessionId
          : createSessionId(`subagent_${agentId}`);
      const child = await this.sessionStore.getSession(childSessionId as SessionId);
      // child 在本进程启动后仍有落盘：另一个进程正在运行它，不是遗留。
      if (!child || child.time.updated >= runtimeStartedAt) continue;
      if (childHasTerminalOutcome(await this.sessionStore.messages({ sessionID: child.id }))) {
        continue;
      }
      const input = part.state.input as Record<string, unknown>;
      notifications.push(
        formatLocalAgentTaskNotification({
          agentId,
          agentType:
            typeof input.subagent_type === "string" && input.subagent_type.trim()
              ? input.subagent_type.trim()
              : "Subagent",
          description:
            typeof input.description === "string" && input.description.trim()
              ? input.description
              : "Subagent",
          error: PREVIOUS_RUNTIME_EXIT_REASON,
          outputFile: outputFile ?? "",
          parentToolCallId: part.callID,
          status: "failed",
        }),
      );
    }
  }
  if (notifications.length === 0) return undefined;
  return [
    "The previous TCode runtime process for this workspace exited unexpectedly (for example, because the system ran out of memory).",
    `${notifications.length === 1 ? "This background agent was" : "These background agents were"} still running and stopped with it. ${notifications.length === 1 ? "It" : "They"} will not report back.`,
    "Before relaunching, check what each agent already changed, then decide whether the work still needs to run. Tell the user if they are waiting on it.",
    "",
    ...notifications,
  ].join("\n");
}

function childHasTerminalOutcome(messages: readonly MessageWithParts[]): boolean {
  const last = messages.findLast((message) => message.info.role === "assistant");
  if (!last || last.info.role !== "assistant") return false;
  if (last.info.error) return last.info.error.name !== STREAM_RECOVERY_DISCARDED_ERROR_NAME;
  if (last.parts.some((part) => part.type === "tool")) return false;
  return Boolean(last.info.time.completed || last.info.finish);
}
