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
import { buildRereadInstructionContext, rereadInstructionSources } from "./context.js";
import { runCompactSessionStartHooks } from "./hooks.js";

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
  // plan 文件、补回文件和指令文件互不依赖，并行读取。
  const [planFileReferenceEntry, fileRestore, instructionReread] = await Promise.all([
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
    rereadInstructionSources(runtime, input.traceContext, input.abortSignal),
  ]);
  throwIfTurnAborted(input.abortSignal);
  const rereadInstructionContext = instructionReread
    ? buildRereadInstructionContext(runtime, instructionReread, input.model)
    : undefined;
  const agentListingEntry = collectRuntimeAgentListing(
    runtime,
    input.preservedEntries,
    input.agentListingTools ?? runtime.getTools(input.model),
  );
  const skillsListingEntry = collectSkillsListing(
    runtime,
    input.preservedEntries,
    input.agentListingTools ?? runtime.getTools(input.model),
  );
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
          rereadInstructionContext,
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
  const compactSessionStart = await runCompactSessionStartHooks(
    runtime,
    input.preservedEntries,
    input.traceContext,
    input.abortSignal,
    input.model,
  );
  throwIfTurnAborted(input.abortSignal);
  const postCompactReminderEntries = [
    ...fileRestore.entries,
    ...(planFileReferenceEntry ? [planFileReferenceEntry] : []),
    ...(planModeReminderBody
      ? [systemReminderAttachmentEntry("runtime_mode", planModeReminderBody)]
      : []),
    ...(agentListingEntry ? [agentListingEntry] : []),
    ...(skillsListingEntry ? [skillsListingEntry] : []),
    ...restateContextAfterCompact(runtime, input.activeEntries, input.preservedEntries),
    ...(compactSessionStart.entry ? [compactSessionStart.entry] : []),
  ];

  return {
    fileRestore,
    instructionReread,
    compactSessionStart,
    leadingReminderEntries,
    postCompactReminderEntries,
  };
}
