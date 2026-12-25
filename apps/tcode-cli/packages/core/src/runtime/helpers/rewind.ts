import {
  RewindScope,
  SessionEventType,
  parseCheckpointCreatedPayload,
  parseCompactBoundaryPayload,
} from "../deps.js";
import type {
  CompactBoundaryPayload,
  MessageId,
  MessageWithParts,
  SessionEvent,
  SessionId,
  DiffHunk,
  CheckpointCreatedPayload,
  RewindTargetEvaluation,
  WorkspaceCheckpointArtifact,
  ToolExecutionResult,
} from "../deps.js";
import type { WorkspaceRewindRestoredFile } from "../types.js";
import { isPlainRecord, isRuntimeDiffHunk } from "./data.js";
import { sanitizeSystemReminderBody } from "../../system-reminder/source.js";
import { createStructuredPatch } from "../../tool/diff.js";

export const WORKSPACE_CHECKPOINT_CONTENT_TYPE = "application/vnd.tcode.workspace-checkpoint+json";

interface FileMutationCheckpointCandidate {
  /** 变更后内容；null 表示变更之后文件不存在（删除、移动的源文件）。 */
  content?: string | null;
  filePath: string;
  originalFile: string | null;
  structuredPatch: DiffHunk[];
  type?: string;
}

/** ApplyPatch 结果里的文件类型，与 contracts 的 ApplyPatchFileChange.type 一致。 */
const APPLY_PATCH_FILE_TYPES = new Set(["add", "update", "delete", "move"]);

interface RewindEvaluationItem {
  compactBoundary?: CompactBoundaryPayload;
  id: string;
}

/** Write、Edit 的单文件结果；多文件的 ApplyPatch 结果走 getApplyPatchCheckpointCandidates。 */
function getFileMutationCheckpointCandidate(
  output: unknown,
): FileMutationCheckpointCandidate | undefined {
  if (!isPlainRecord(output)) return undefined;
  if (typeof output.filePath !== "string" || output.filePath.length === 0) return undefined;
  if (!Array.isArray(output.structuredPatch)) return undefined;
  if (output.originalFile !== null && typeof output.originalFile !== "string") return undefined;

  const structuredPatch = output.structuredPatch.filter(isRuntimeDiffHunk);
  if (structuredPatch.length !== output.structuredPatch.length) return undefined;

  return {
    content: typeof output.content === "string" ? output.content : undefined,
    filePath: output.filePath,
    originalFile: output.originalFile,
    structuredPatch,
    type: typeof output.type === "string" ? output.type : undefined,
  };
}

/**
 * 从工具结果里取出需要写入工作区检查点的文件变更，按发生顺序返回。
 *
 * Write、Edit 的结果是单个文件；ApplyPatch 的结果是 `files[]`，每个文件一项。
 * 无法识别的结果、缺少变更前后内容的旧版 ApplyPatch 结果都返回空数组：宁可不记录检查点，
 * 也不能记录一份不完整的检查点，让“撤销”只还原其中一部分文件。
 */
export function getFileMutationCheckpointCandidates(
  output: unknown,
): FileMutationCheckpointCandidate[] {
  const single = getFileMutationCheckpointCandidate(output);
  if (single) return [single];

  return getApplyPatchCheckpointCandidates(output);
}

function getApplyPatchCheckpointCandidates(output: unknown): FileMutationCheckpointCandidate[] {
  if (!isPlainRecord(output) || !Array.isArray(output.files) || output.files.length === 0) {
    return [];
  }

  const candidates: FileMutationCheckpointCandidate[] = [];
  for (const file of output.files) {
    if (!isPlainRecord(file)) return [];
    if (typeof file.filePath !== "string" || file.filePath.length === 0) return [];
    if (typeof file.type !== "string" || !APPLY_PATCH_FILE_TYPES.has(file.type)) return [];
    if (!Array.isArray(file.structuredPatch) || !file.structuredPatch.every(isRuntimeDiffHunk)) {
      return [];
    }
    if (file.originalFile !== null && typeof file.originalFile !== "string") return [];
    if (file.content !== null && typeof file.content !== "string") return [];

    if (file.type !== "move") {
      candidates.push({
        content: file.content,
        filePath: file.filePath,
        originalFile: file.originalFile,
        structuredPatch: file.structuredPatch,
        type: file.type,
      });
      continue;
    }

    // 移动 = 源文件删除 + 目标文件新增；撤销时按相反顺序先删目标、再还原源。
    if (typeof file.movePath !== "string" || file.movePath.length === 0) return [];
    candidates.push(
      {
        content: null,
        filePath: file.filePath,
        originalFile: file.originalFile,
        structuredPatch: createStructuredPatch({
          filePath: file.filePath,
          newContent: "",
          oldContent: file.originalFile ?? "",
        }),
        type: "delete",
      },
      {
        content: file.content,
        filePath: file.movePath,
        originalFile: null,
        structuredPatch: createStructuredPatch({
          filePath: file.movePath,
          newContent: file.content ?? "",
          oldContent: "",
        }),
        type: "add",
      },
    );
  }

  return candidates;
}

/** 把一次工具调用产生的全部文件变更写成同一份检查点工件，文件顺序即变更发生顺序。 */
export function stringifyWorkspaceCheckpointArtifact(
  candidates: readonly FileMutationCheckpointCandidate[],
  result: ToolExecutionResult,
): string {
  const artifact: WorkspaceCheckpointArtifact = {
    createdAt: new Date().toISOString(),
    files: candidates.map((candidate) => ({
      ...(candidate.content !== undefined ? { afterContent: candidate.content } : {}),
      afterContentLength: candidate.content?.length,
      beforeContent: candidate.originalFile,
      existedBefore: candidate.originalFile !== null,
      path: candidate.filePath,
      structuredPatch: candidate.structuredPatch,
    })),
    kind: "workspace_file_before_change",
    toolCallId: result.toolCallId,
    toolName: result.toolName,
    version: 1,
  };

  return JSON.stringify(artifact, null, 2);
}

export function selectCheckpointForRewind(
  events: readonly SessionEvent[],
  checkpointId?: string,
): CheckpointCreatedPayload | undefined {
  const checkpoints = events
    .filter((event) => event.type === SessionEventType.CheckpointCreated)
    .map((event) => parseCheckpointCreatedPayload(event.payload))
    .filter(
      (checkpoint) =>
        checkpoint.scope === RewindScope.Workspace || checkpoint.scope === RewindScope.Both,
    );

  if (checkpointId) {
    return checkpoints.find((checkpoint) => checkpoint.checkpointId === checkpointId);
  }

  return checkpoints.at(-1);
}

export function selectCheckpointForMessage(
  events: readonly SessionEvent[],
  targetMessageId: MessageId,
): CheckpointCreatedPayload | undefined {
  return selectCheckpointForMessages(events, [targetMessageId]);
}

export function selectCheckpointsForMessages(
  events: readonly SessionEvent[],
  targetMessageIds: Iterable<MessageId>,
): CheckpointCreatedPayload[] {
  const targetMessageIdSet = new Set(targetMessageIds);
  if (targetMessageIdSet.size === 0) return [];

  return events
    .filter((event) => event.type === SessionEventType.CheckpointCreated)
    .map((event) => parseCheckpointCreatedPayload(event.payload))
    .filter(
      (checkpoint) =>
        checkpoint.scope === RewindScope.Workspace || checkpoint.scope === RewindScope.Both,
    )
    .filter((checkpoint) =>
      Array.from(targetMessageIdSet).some((targetMessageId) =>
        checkpointMatchesMessage(checkpoint, targetMessageId),
      ),
    );
}

export function selectCheckpointForMessages(
  events: readonly SessionEvent[],
  targetMessageIds: Iterable<MessageId>,
): CheckpointCreatedPayload | undefined {
  return selectCheckpointsForMessages(events, targetMessageIds).at(-1);
}

export function activeSuffixMessageIdsForRewind(
  messages: readonly MessageWithParts[],
  targetMessageId: MessageId,
): MessageId[] {
  const targetIndex = messages.findIndex((message) => message.info.id === targetMessageId);
  if (targetIndex < 0) return [];

  return messages.slice(targetIndex).map((message) => message.info.id as MessageId);
}

function checkpointMatchesMessage(
  checkpoint: CheckpointCreatedPayload,
  targetMessageId: MessageId,
): boolean {
  return (
    checkpoint.messageId === targetMessageId ||
    checkpoint.targetMessageId === targetMessageId ||
    checkpoint.toolMessageId === targetMessageId
  );
}

export function previewTextFromMessage(message: MessageWithParts): string | undefined {
  const textPart =
    message.parts.find((part) => part.type === "text" && !part.synthetic) ??
    message.parts.find((part) => part.type === "text");
  if (!textPart || textPart.type !== "text") return undefined;

  const compact = textPart.text.replace(/\s+/g, " ").trim();
  if (compact.length === 0) return undefined;
  return compact.length > 140 ? `${compact.slice(0, 137)}...` : compact;
}

export function buildMessageRewindEvaluationItems(
  messages: readonly MessageWithParts[],
): RewindEvaluationItem[] {
  return messages.map((message) => {
    const compactionPart = message.parts.find(
      (part) => part.type === "compaction" && part.compactBoundary,
    );
    if (compactionPart?.type !== "compaction" || !compactionPart.compactBoundary) {
      return { id: message.info.id };
    }

    return {
      id: message.info.id,
      compactBoundary: parseCompactBoundaryPayload(compactionPart.compactBoundary),
    };
  });
}

export function buildRewindEvaluationItems(
  events: readonly SessionEvent[],
): RewindEvaluationItem[] {
  const items: RewindEvaluationItem[] = [];
  for (const event of events) {
    if (event.type === SessionEventType.CheckpointCreated) {
      const checkpoint = parseCheckpointCreatedPayload(event.payload);
      items.push({ id: checkpoint.targetMessageId ?? checkpoint.messageId });
      continue;
    }

    if (event.type === SessionEventType.CompactBoundary) {
      const compactBoundary = parseCompactBoundaryPayload(event.payload);
      items.push({
        id: `compact_boundary:${compactBoundary.boundaryId}`,
        compactBoundary,
      });
    }
  }
  return items;
}

export function formatConversationRewindNoticeBody(options: {
  keptMessageCount: number;
  preview?: string;
  rewindId: string;
  targetMessageId: MessageId;
}): string {
  return sanitizeSystemReminderBody(
    [
      "Conversation rewind applied.",
      `rewindId: ${options.rewindId}`,
      `targetMessageId: ${options.targetMessageId}`,
      `keptMessageCount: ${options.keptMessageCount}`,
      options.preview ? `rewoundPromptPreview: ${options.preview}` : undefined,
      "Continue from the conversation state before the target user message. Do not assume messages after that target happened in this active branch.",
    ].filter((line): line is string => typeof line === "string" && line.length > 0),
  );
}

export function formatWorkspaceRewindNoticeBody(options: {
  checkpoint: CheckpointCreatedPayload;
  evaluation: RewindTargetEvaluation;
  restoredFiles: WorkspaceRewindRestoredFile[];
  rewindId: string;
}): string {
  const fileLines = options.restoredFiles.map((file) => `${file.action} ${file.path}`).join("\n");
  return sanitizeSystemReminderBody(
    [
      "Workspace rewind applied.",
      `rewindId: ${options.rewindId}`,
      `checkpointId: ${options.checkpoint.checkpointId}`,
      `strategy: ${options.evaluation.strategy}`,
      `restoredFiles: ${options.restoredFiles.length}`,
      fileLines,
      "Conversation history was not rewritten by this file restore.",
    ].filter((line) => line.length > 0),
  );
}

export function formatWorkspaceForkNoticeBody(options: {
  checkpoint: CheckpointCreatedPayload;
  parentSessionId: SessionId;
  restoredFiles: WorkspaceRewindRestoredFile[];
}): string {
  const fileLines = options.restoredFiles.map((file) => `${file.action} ${file.path}`).join("\n");
  return sanitizeSystemReminderBody(
    [
      "This session was forked from a previous session checkpoint.",
      `parentSessionId: ${options.parentSessionId}`,
      `checkpointId: ${options.checkpoint.checkpointId}`,
      `targetMessageId: ${options.checkpoint.messageId}`,
      `restoredSnapshotRef: ${options.checkpoint.snapshotRef}`,
      `restoredFiles: ${options.restoredFiles.length}`,
      fileLines,
      "Continue from this fork. Do not assume messages after the fork point happened in this session.",
    ].filter((line) => line.length > 0),
  );
}

export function formatWorkspaceForkAtMessageNoticeBody(options: {
  parentSessionId: SessionId;
  restoredFiles: WorkspaceRewindRestoredFile[];
  targetMessageId: MessageId;
  undoneCheckpointCount: number;
}): string {
  const fileLines = options.restoredFiles.map((file) => `${file.action} ${file.path}`).join("\n");
  return sanitizeSystemReminderBody(
    [
      "This session was forked from a previous session message.",
      `parentSessionId: ${options.parentSessionId}`,
      `targetMessageId: ${options.targetMessageId}`,
      `undoneCheckpointCount: ${options.undoneCheckpointCount}`,
      `restoredFiles: ${options.restoredFiles.length}`,
      fileLines,
      "Workspace files changed after the fork point were restored to their state at the fork point.",
      "Continue from this fork. Do not assume messages after the fork point happened in this session.",
    ].filter((line) => line.length > 0),
  );
}

export function formatConversationForkNoticeBody(options: {
  parentSessionId: SessionId;
  targetMessageId: MessageId;
}): string {
  return sanitizeSystemReminderBody([
    "This session was forked from a previous session message.",
    `parentSessionId: ${options.parentSessionId}`,
    `targetMessageId: ${options.targetMessageId}`,
    "No workspace checkpoint was restored for this fork.",
    "Continue from this fork. Do not assume messages after the fork point happened in this session.",
  ]);
}

export function formatUnavailableRewindResponse(
  reason: string,
  checkpointId?: string,
  targetMessageId?: MessageId,
): string {
  const target = checkpointId ? ` ${checkpointId}` : "";
  const messageTarget = targetMessageId ? ` ${targetMessageId}` : "";
  switch (reason) {
    case "no_checkpoint_available":
      return "No workspace checkpoint is available yet.";
    case "target_checkpoint_not_found":
      return targetMessageId
        ? `No workspace checkpoint was found for message${messageTarget}.`
        : `Checkpoint${target} was not found.`;
    case "target_message_not_found":
      return `Message${messageTarget} is not available in the active conversation branch.`;
    case "target_message_is_not_user_prompt":
      return `Message${messageTarget} is not a rewindable user prompt.`;
    case "conversation_rewind_requires_session_store":
      return "Conversation rewind is unavailable because session storage is not configured.";
    case "goal_rewind_requires_atomic_target_restore":
      return "Conversation rewind is unavailable because storage cannot restore the previous goal atomically.";
    case "artifact_store_not_configured":
      return "Workspace rewind is unavailable because artifact storage is not configured.";
    case "file_system_port_not_configured":
      return "Workspace rewind is unavailable because file-system access is not configured.";
    case "checkpoint_snapshot_unavailable":
      return `Checkpoint${target} cannot be restored because its snapshot artifact is unavailable.`;
    case "target_covered_by_compact_requires_fork":
      return `Message${messageTarget || target} is covered by compact for conversation rewind; create a fork to rewind conversation history.`;
    default:
      return `Workspace rewind is unavailable: ${reason}.`;
  }
}
