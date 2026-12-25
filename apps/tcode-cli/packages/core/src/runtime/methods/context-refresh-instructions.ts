import {
  buildEnvironmentAnnouncement,
  type EnvironmentSnapshot,
} from "../../context/sections/env-info.js";
import {
  instructionFileRecord,
  parseLegacyInstructionFiles,
  renderInstructionDelta,
} from "../../context/sections/instruction-files.js";
import type {
  ContextBuildResult,
  ContextMetaUserAttachment,
  InstructionAnnouncement,
  InstructionRefreshReason,
} from "../../context/types.js";
import {
  systemReminderAttachmentEntry,
  type RuntimeAttachmentEntry,
  type RuntimeMessageEntry,
} from "../../agent/message-history.js";
import { resolveGenUiOutputDirectory } from "../helpers/gen-ui-output.js";
import type { AgentRuntimeInternal } from "../internal.js";

export function environmentAttachment(
  announcement: NonNullable<ReturnType<typeof buildEnvironmentAnnouncement>>,
): RuntimeAttachmentEntry {
  return {
    ...systemReminderAttachmentEntry("environment", announcement.content),
    metadata: { source: "environment", environment: announcement.environment },
  };
}

/**
 * context builder 加了 Desktop 段（tcode_desktop，且不是 custom system prompt、workflow 子代理、subagent）时，
 * 环境公告带 Desktop 段与会话的 Gen UI 输出目录；否则都不带。
 */
export function withDesktopContext(
  runtime: AgentRuntimeInternal,
  snapshot: EnvironmentSnapshot,
  sessionId: string = runtime.sessionId,
  workspacePath?: string,
): EnvironmentSnapshot {
  const { visualizationDirectory: _directory, desktopContext: _desktop, ...current } = snapshot;
  if (
    !runtime.latestContextBuildResult?.sections.some(
      (section) => section.source === "desktop_context",
    )
  )
    return current;
  const directory = resolveGenUiOutputDirectory(runtime, sessionId, workspacePath);
  return {
    ...current,
    desktopContext: true,
    ...(directory ? { visualizationDirectory: directory } : {}),
  };
}

/**
 * fork 给子会话写的环境更新：其余事实沿用 previous，Desktop 段与 Gen UI 目录按 runtime 当前状态重新取，
 * 目录用子会话 id；没有变化时返回 undefined。传入 childCwd 时 cwd 取它，目录也按它计算。
 */
export function buildChildEnvironmentUpdate(
  runtime: AgentRuntimeInternal,
  previous: EnvironmentSnapshot,
  childSessionId: string,
  hasFullBlock: boolean,
  childCwd?: string,
): RuntimeAttachmentEntry | undefined {
  const child = childCwd ? { ...previous, cwd: childCwd } : previous;
  const announcement = buildEnvironmentAnnouncement(
    withDesktopContext(runtime, child, childSessionId, childCwd),
    previous,
    hasFullBlock,
    runtime.config.workMode,
  );
  return announcement ? environmentAttachment(announcement) : undefined;
}

export function currentInstructions(
  result: ContextBuildResult | undefined,
): ContextMetaUserAttachment | undefined {
  return result?.metaUserAttachments.find((item) => item.source === "context_prefix");
}

/**
 * 指令公告（指令文件与 Memory 索引）发出后不改写，变化在末尾追加增量。
 * 已公告的文件只从历史推出：最后一条完整公告，再按顺序套用之后的增量（files 覆盖同路径，removed 删除）。
 */
export function buildInstructionAnnouncement(
  current: ContextMetaUserAttachment | undefined,
  entries: readonly RuntimeMessageEntry[],
  reason: InstructionRefreshReason,
  unreadable: ReadonlySet<string> = new Set(),
): RuntimeAttachmentEntry | undefined {
  const announced = announcedInstructionFiles(entries);
  if (!announced) return current ? fullInstructionAttachment(current) : undefined;
  const currentFiles = current?.files ?? [];
  const changed = currentFiles.filter((file) => {
    const previous = announced.get(file.path);
    const record = instructionFileRecord(file);
    return !previous || previous.hash !== record.hash || previous.type !== record.type;
  });
  // 读不出来的文件不算删除，模型保留已宣告的副本。
  const removed = [...announced.keys()].filter(
    (path) => !unreadable.has(path) && !currentFiles.some((file) => file.path === path),
  );
  if (changed.length === 0 && removed.length === 0) return undefined;
  return instructionAttachment(renderInstructionDelta(changed, removed, reason), {
    files: changed.map(instructionFileRecord),
    ...(removed.length > 0 ? { removed } : {}),
    reason,
  });
}

export function fullInstructionAttachment(
  current: ContextMetaUserAttachment,
): RuntimeAttachmentEntry {
  return instructionAttachment(current.content, {
    files: (current.files ?? []).map(instructionFileRecord),
  });
}

export function announcedInstructionFiles(
  entries: readonly RuntimeMessageEntry[],
): Map<string, InstructionAnnouncement["files"][number]> | undefined {
  const records = entries.filter(
    (entry): entry is RuntimeAttachmentEntry =>
      entry.kind === "attachment" && entry.metadata.source === "context_prefix",
  );
  const fullIndex = records.findLastIndex((record) => !record.metadata.instructions?.reason);
  if (fullIndex === -1) return undefined;
  const files = new Map<string, InstructionAnnouncement["files"][number]>();
  for (const record of records.slice(fullIndex)) {
    // 旧记录没有 metadata，只可能是完整公告；按标题行拆出文件。
    const announcement = record.metadata.instructions ?? {
      files: parseLegacyInstructionFiles(record.content),
    };
    for (const file of announcement.files) files.set(file.path, file);
    for (const path of announcement.removed ?? []) files.delete(path);
  }
  return files;
}

function instructionAttachment(
  content: string,
  instructions: InstructionAnnouncement,
): RuntimeAttachmentEntry {
  return {
    ...systemReminderAttachmentEntry("context_prefix", content),
    metadata: { source: "context_prefix", instructions },
  };
}
