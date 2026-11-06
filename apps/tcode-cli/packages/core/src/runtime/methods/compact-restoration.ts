import type { Model, TraceContext } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import {
  systemReminderAttachmentEntry,
  type RuntimeMessageEntry,
} from "../../agent/message-history.js";
import { collectRuntimeAgentListing } from "../helpers/agent-listing.js";
import {
  restorePostCompactFiles,
  readApprovedPlanFileReferenceEntry,
  throwIfTurnAborted,
  hasFullRuntimeModeReminder,
  buildRuntimeModeReminderBody,
} from "../helpers/index.js";
import {
  collectSkillsListing,
  buildCompactLeadingAnnouncements,
  resolveSessionContextAnnouncement,
  restateContextAfterCompact,
} from "./context-refresh.js";

/** 在摘要产出后准备恢复内容，返回候选；调用方持久化成功后才提交读取状态与历史。 */
export async function prepareCompactRestoration(
  runtime: AgentRuntimeInternal,
  input: {
    abortSignal?: AbortSignal;
    traceContext: TraceContext;
    model: Model;
    activeEntries: readonly RuntimeMessageEntry[];
    preservedEntries: readonly RuntimeMessageEntry[];
    runtimeCompactTools: readonly { name: string }[];
    agentListingTools?: readonly { name: string }[];
  },
) {
  // 文件恢复重读磁盘，候选结果只在压缩持久化成功后写回共享读取状态。
  const [planFileReferenceEntry, fileRestore] = await Promise.all([
    runtime.fileSystemPort
      ? readApprovedPlanFileReferenceEntry({
          abortSignal: input.abortSignal,
          fileSystemPort: runtime.fileSystemPort,
          sessionId: runtime.sessionId,
          traceContext: input.traceContext,
          workspaceRoot: runtime.workspaceRoot,
        })
      : undefined,
    restorePostCompactFiles(runtime, {
      abortSignal: input.abortSignal,
      preservedEntries: input.preservedEntries,
      traceContext: input.traceContext,
    }),
  ]);
  throwIfTurnAborted(input.abortSignal);
  const agentListingEntry = collectRuntimeAgentListing(
    runtime,
    input.preservedEntries,
    input.agentListingTools ?? runtime.getTools(input.model),
  );
  const skillsListingEntry = collectSkillsListing(runtime, input.preservedEntries);
  const leadingReminderEntries =
    input.preservedEntries.length > 0
      ? buildCompactLeadingAnnouncements(
          runtime,
          input.preservedEntries,
          await resolveSessionContextAnnouncement(
            runtime,
            input.preservedEntries,
            "compaction",
            input.traceContext,
            input.abortSignal,
          ),
        )
      : [];
  const planModeReminderBody = hasFullRuntimeModeReminder(input.preservedEntries)
    ? null
    : buildRuntimeModeReminderBody(
        [],
        runtime.getMode(),
        runtime.getPlanEnabled(),
        runtime.config.taskType === "subagent_child"
          ? {
              askUserQuestionAvailable: input.runtimeCompactTools.some(
                (tool) => tool.name === "AskUserQuestion",
              ),
            }
          : undefined,
      );
  const postCompactReminderEntries = [
    ...fileRestore.entries,
    ...(planFileReferenceEntry ? [planFileReferenceEntry] : []),
    ...(planModeReminderBody
      ? [systemReminderAttachmentEntry("runtime_mode", planModeReminderBody)]
      : []),
    ...(agentListingEntry ? [agentListingEntry] : []),
    ...(skillsListingEntry ? [skillsListingEntry] : []),
    ...restateContextAfterCompact(runtime, input.activeEntries, input.preservedEntries),
  ];

  return { fileRestore, leadingReminderEntries, postCompactReminderEntries };
}
