import { formatLocalIsoDate, type TraceContext } from "@tcode/contracts";
import { buildCurrentDateSection } from "../../context/sections/current-date.js";
import {
  buildEnvironmentAnnouncement,
  buildModelSection,
  environmentSnapshot,
  isEnvInfoGitRepository,
  type EnvironmentSnapshot,
} from "../../context/sections/env-info.js";
import {
  systemReminderAttachmentEntry,
  type RuntimeAttachmentEntry,
} from "../../agent/message-history.js";
import {
  buildDateChangeReminderBody,
  buildLanguageReminderBody,
  buildOutputStyleInstructionsBody,
  LANGUAGE_CLEARED_REMINDER,
  languageOfReminderBody,
  OUTPUT_STYLE_RESET_REMINDER,
} from "../helpers/runtime-reminders.js";
import { querySourceForTask } from "./turn-model-step-usage.js";
import { commitTurnRequestEntries } from "./turn-output-token-continuation.js";
import type { TurnRequestState } from "./turn-loop-state.js";
import { countContextPrefixMessages, traceContextToLogContext } from "../deps.js";
import type { ContextBuildResult, Model, OutputStylePromptConfig } from "../deps.js";
import type { RuntimeMessageEntry } from "../../agent/message-history.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { buildContextHistoryEntries } from "./context-history-entries.js";
import { throwIfTurnAborted } from "../helpers/turn-errors.js";
import { buildProjectionAnchor } from "./projection-anchor.js";
import { persistRuntimeReminderMessage } from "./runtime-reminder-persistence.js";
import { supersedeContextComposition } from "../context-composition/state.js";
import { promptSnapshotFor } from "../helpers/prompt-snapshot.js";
import {
  announcedInstructionFiles,
  buildChildEnvironmentUpdate,
  buildInstructionAnnouncement,
  currentInstructions,
  environmentAttachment,
  fullInstructionAttachment,
  withDesktopContext,
} from "./context-refresh-instructions.js";

import {
  lastAnnouncedAttachments,
  previewSessionContextAnnouncement,
  resolveSessionContextAnnouncement,
} from "./context-refresh-session-context.js";

export { buildChildEnvironmentUpdate };
export { previewSessionContextAnnouncement, resolveSessionContextAnnouncement };
import { collectSkillsListingAttachment } from "../../skills/listing.js";
import { currentSkillCatalog } from "./context.js";

export function rebuildContextPrefix(
  runtime: AgentRuntimeInternal,
  options: { model?: Model; turnRequestEntries?: readonly RuntimeMessageEntry[] } = {},
): readonly RuntimeMessageEntry[] {
  // 通知在 microtask 之后才发出（bootstrap tracker 合并），届时下面的同步重建已经完成。
  supersedeContextComposition(runtime, "context_prefix");
  if (!runtime.contextBuilder || !runtime.contextInitialized) {
    // 首轮 context 初始化前，model/outputStyle 变更只能刷新同步预览，
    // 不能把 config-only fallback envInfo 写入 config.envInfo。否则真实 context source
    // 会以为 envInfo 已由外部显式提供，跳过平台和 git 探测。
    if (runtime.contextBuilder) {
      runtime.contextBuilder = runtime.createContextBuilderFromSnapshot(
        runtime.createConfigOnlyContextSnapshot(runtime.workingDirectory),
        runtime.memoryRoot,
        {
          memoryIndexContent: runtime.memoryIndexContent,
          model: options.model,
          persistEnvInfo: false,
        },
      );
    }
    return options.turnRequestEntries ?? runtime.messageHistory.borrowReadOnlyRuntimeEntries();
  }

  const contextSnapshot =
    runtime.contextSourceSnapshot ??
    runtime.createConfigOnlyContextSnapshot(runtime.workingDirectory);
  runtime.contextBuilder = runtime.createContextBuilderFromSnapshot(
    contextSnapshot,
    runtime.memoryRoot,
    { memoryIndexContent: runtime.memoryIndexContent, model: options.model },
  );
  const effectiveContextResult = runtime.contextBuilder.build();
  // 主会话的 prompt 快照适用于这个模型时，system 用快照记录的字节，不用当前代码的渲染结果。
  const snapshot = promptSnapshotFor(runtime, options.model);
  const contextEntries: RuntimeMessageEntry[] = snapshot
    ? snapshot.system.map((message) => ({ message: structuredClone(message) }))
    : buildContextHistoryEntries(effectiveContextResult);
  const canonicalEntries = runtime.messageHistory.borrowReadOnlyRuntimeEntries();
  const canonicalConversationEntries = canonicalEntries.slice(
    countContextPrefixMessages(canonicalEntries),
  );

  runtime.latestContextBuildResult = effectiveContextResult;
  runtime.messageHistory.replaceMessages([...contextEntries, ...canonicalConversationEntries]);

  const turnEntries = options.turnRequestEntries;
  if (!turnEntries) return runtime.messageHistory.borrowReadOnlyRuntimeEntries();
  return [...contextEntries, ...turnEntries.slice(countContextPrefixMessages(turnEntries))];
}

// 输入附件中的环境、模型、output style 指令与回复语言
// （environment → model → output_style_instructions → language）。
// ToolSearch 公告、agent listing、skills 由 turn-loop 紧随其后追加。
export async function appendRuntimeContextAnnouncements(
  runtime: AgentRuntimeInternal,
  state: TurnRequestState,
  model: Model,
  outputStyle: OutputStylePromptConfig | undefined,
  traceContext: TraceContext,
  signal?: AbortSignal,
): Promise<void> {
  const contextResult = runtime.latestContextBuildResult;
  // 回复语言与环境互不依赖，先发出拉取再读环境，两者的等待重叠。
  const replyLanguage = readCurrentReplyLanguage(runtime, traceContext, signal);
  const environment = announcesEnvironment(contextResult)
    ? await resolveCurrentEnvironment(
        runtime,
        latestAnnouncedEnvironment(state.entries),
        traceContext,
        signal,
      )
    : undefined;
  const attachments = buildRuntimeContextAnnouncements(runtime, state.entries, {
    contextResult,
    environment,
    model,
    outputStyle,
    replyLanguage: await replyLanguage,
  });
  throwIfTurnAborted(signal);
  await persistAnnouncements(runtime, state, attachments, traceContext);
}

function announcesEnvironment(contextResult: ContextBuildResult | undefined): boolean {
  return contextResult?.sections.some((section) => section.source === "env_info") === true;
}

/**
 * 回复语言只对主线程宣告，每次收集都向 Host 读当前设置（不推送、不缓存）。
 * null 是没有设置；undefined 是不读或读取失败，只跳过本次公告，不影响本轮。
 * 返回的 promise 不会 reject（docs/i18n/agent-reply-language.md）。
 */
async function readCurrentReplyLanguage(
  runtime: AgentRuntimeInternal,
  traceContext: TraceContext,
  signal?: AbortSignal,
): Promise<string | null | undefined> {
  const read = runtime.readReplyLanguage;
  if (!read || querySourceForTask(runtime.config.taskType) !== "main_turn") return undefined;
  try {
    // await 同时接住端口的同步 throw 与 reject。
    return await read({ sessionId: runtime.sessionId, signal, traceContext });
  } catch (error) {
    // 每次收集输入附件都会读一次，与消息流同量级：只记 debug，生产不落盘。
    runtime.logger?.debug("Reply language read skipped", {
      ...traceContextToLogContext(traceContext),
      event: "reply_language.read_skipped",
      module: "core.runtime",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

/**
 * 环境、模型、output style 指令与回复语言公告的纯计算部分；当前环境与回复语言由调用方先读好传入。
 * 输入附件收集（读当前环境）与 context 组成预演（只用历史或启动快照）共用，二者产出同一组公告。
 */
export function buildRuntimeContextAnnouncements(
  runtime: AgentRuntimeInternal,
  entries: readonly RuntimeMessageEntry[],
  input: {
    contextResult: ContextBuildResult | undefined;
    environment: EnvironmentSnapshot | undefined;
    model: Model;
    outputStyle: OutputStylePromptConfig | undefined;
    /** Host 的回复语言设置；null 是没有设置；缺省（不读、读取失败、context 组成预演）时不改变。 */
    replyLanguage?: string | null;
  },
): RuntimeAttachmentEntry[] {
  if (!announcesEnvironment(input.contextResult)) return [];
  const last = lastAnnouncedAttachments(entries);
  const attachments: RuntimeAttachmentEntry[] = [];
  const previous = environmentOf(last.get("environment"))?.snapshot;
  const hasFullBlock = entries.some((entry) => environmentOf(entry)?.full);
  const environment = input.environment && withDesktopContext(runtime, input.environment);
  const announcement = environment
    ? buildEnvironmentAnnouncement(environment, previous, hasFullBlock, runtime.config.workMode)
    : null;
  if (announcement) attachments.push(environmentAttachment(announcement));
  const identity = buildModelSection(input.model)!;
  if (last.get("model")?.content !== identity.content) {
    attachments.push(systemReminderAttachmentEntry("model", identity.content));
  }
  // output style 只对主线程宣告。内容与最近一次宣告不同时再宣告；
  // 清除风格时，若最近一次宣告的是某个风格，宣告一次重置。
  if (querySourceForTask(runtime.config.taskType) === "main_turn") {
    const previousStyle = last.get("output_style_instructions")?.content;
    const instructions =
      buildOutputStyleInstructionsBody(input.outputStyle) ??
      (previousStyle === undefined ? undefined : OUTPUT_STYLE_RESET_REMINDER);
    if (instructions !== undefined && instructions !== previousStyle) {
      attachments.push(systemReminderAttachmentEntry("output_style_instructions", instructions));
    }
    // 回复语言同理：与最近一次宣告不同时再宣告；没有设置（null）时，若最近一次宣告的是
    // 某个语言，宣告一次清除。读取失败是暂时的，不当作清除，否则下次读到同一语言会再公告一次。
    const previousLanguage = last.get("language")?.content;
    const language = input.replyLanguage
      ? buildLanguageReminderBody(input.replyLanguage)
      : input.replyLanguage === null && previousLanguage !== undefined
        ? LANGUAGE_CLEARED_REMINDER
        : undefined;
    if (language !== undefined && language !== previousLanguage) {
      attachments.push(systemReminderAttachmentEntry("language", language));
    }
  }
  return attachments;
}

/**
 * 不做 IO 的当前环境：沿用历史里最近一次公告（没有时用启动快照），只换上当前 cwd 与 shell。
 */
export function baselineCurrentEnvironment(
  runtime: AgentRuntimeInternal,
  previous: EnvironmentSnapshot | undefined,
): EnvironmentSnapshot | undefined {
  const initial = runtime.contextSourceSnapshot?.envInfo ?? runtime.config.envInfo;
  const additionalWorkingDirectories = runtime.config.additionalDirectories ?? [];
  const baseline =
    previous ?? (initial ? environmentSnapshot(initial, additionalWorkingDirectories) : undefined);
  if (!baseline) return undefined;
  return {
    ...baseline,
    cwd: runtime.workingDirectory,
    shell: runtime.config.bashShellSelection?.display.name ?? baseline.shell,
    additionalWorkingDirectories: [...additionalWorkingDirectories],
  };
}

async function resolveCurrentEnvironment(
  runtime: AgentRuntimeInternal,
  previous: EnvironmentSnapshot | undefined,
  trace: TraceContext,
  signal?: AbortSignal,
): Promise<EnvironmentSnapshot | undefined> {
  const initial = runtime.contextSourceSnapshot?.envInfo ?? runtime.config.envInfo;
  const additionalWorkingDirectories = runtime.config.additionalDirectories ?? [];
  const baseline =
    previous ?? (initial ? environmentSnapshot(initial, additionalWorkingDirectories) : undefined);
  if (!baseline) return undefined;
  const cwd = runtime.workingDirectory;
  const shell = runtime.config.bashShellSelection?.display.name;
  const port = runtime.contextSourcePort;
  if (cwd === baseline.cwd || !port) {
    const current = baselineCurrentEnvironment(runtime, previous)!;
    if (!runtime.repositoryRecheckPending || !port) return current;
    // 修复原因：目录不变时沿用历史，冷恢复后的新 runtime 就一直报告存储里的"是否仓库"；
    // 会话中途 git init 后冷恢复，环境公告仍写 false。新 runtime 第一次公告重读一次，只取是否仓库，
    // 平台、shell、系统版本仍沿用历史。
    const facts = await port.resolveEnvironment(
      { workingDirectory: cwd, effectiveShellDisplayName: shell, trace },
      { signal },
    );
    throwIfTurnAborted(signal);
    runtime.repositoryRecheckPending = false;
    return { ...current, isGitRepository: isEnvInfoGitRepository(facts) };
  }
  // 新目录的仓库属性必须重新探测，不能沿用起始目录冻结的 envInfo。
  const facts = await port.resolveEnvironment(
    { workingDirectory: cwd, effectiveShellDisplayName: shell, trace },
    { signal },
  );
  throwIfTurnAborted(signal);
  runtime.repositoryRecheckPending = false;
  // cwd/shell 与事实来自同一次读取，公告自洽。IO 期间的变化不重试：
  // 历史是唯一基线，下一次请求比较最新公告与当前状态时再宣告。
  return environmentSnapshot(
    { ...facts, cwd, shell: shell ?? facts.shell },
    additionalWorkingDirectories,
  );
}

/**
 * skill 列表增量：按实时目录的当前快照，对给定历史回放已公告的行。
 * 输入附件收集对比整段历史，compaction 对比保留段（否则 compact 后第一次请求没有 skill 名单）。
 * 已恢复的列表不改写：冷恢复、rewind 后变化的行由下一次收集追加，prompt 前缀保持字节稳定。
 */
export function collectSkillsListing(
  runtime: AgentRuntimeInternal,
  entries: readonly RuntimeMessageEntry[],
  tools: readonly { name: string }[],
): RuntimeAttachmentEntry | undefined {
  return collectSkillsListingAttachment({
    outcome: currentSkillCatalog(runtime),
    entries,
    tools,
    metadataBudget: runtime.config.skillMetadataBudget,
  });
}

/**
 * 保留供 rewind 等本地调用方使用的兼容入口。上游改为按历史指纹追加增量，
 * 已恢复的 skill 列表不再原位改写，变化由下一次请求收集自动追加。
 */
export function refreshRestoredAnnouncements(_runtime: AgentRuntimeInternal): void {}

export async function appendRuntimeSkillsAnnouncement(
  runtime: AgentRuntimeInternal,
  state: TurnRequestState,
  tools: readonly { name: string }[],
  traceContext: TraceContext,
): Promise<void> {
  const entry = collectSkillsListing(runtime, state.entries, tools);
  await persistAnnouncements(runtime, state, entry ? [entry] : [], traceContext);
}

/**
 * 请求前公告：instructions → session_context → date。
 * 每次模型请求前都运行，不受输入附件的跳过规则影响。
 */
export async function appendRequestAnnouncements(
  runtime: AgentRuntimeInternal,
  state: TurnRequestState,
  traceContext: TraceContext,
  signal?: AbortSignal,
): Promise<void> {
  const sessionContext = await resolveSessionContextAnnouncement(
    runtime,
    state.entries,
    "request",
    traceContext,
    signal,
  );
  await persistAnnouncements(
    runtime,
    state,
    buildRequestAnnouncements(runtime, state.entries, sessionContext),
    traceContext,
  );
}

/**
 * 按给定历史去重后需要宣告的请求前公告；compaction 也用它放置 summary 之前的公告。
 * 指令文件（含 Memory 索引）在 runtime 运行中不变：历史中没有才宣告，不比对内容；
 * 从库加载历史后不改写既有内容，变化由下一次请求收集按增量追加。
 * compact 移除旧公告后按剩余历史重新宣告一次。Git 会话上下文由调用方按同一规则先读好传入。
 */
export function buildRequestAnnouncements(
  runtime: AgentRuntimeInternal,
  entries: readonly RuntimeMessageEntry[],
  sessionContext?: RuntimeAttachmentEntry,
  contextResult: ContextBuildResult | undefined = runtime.latestContextBuildResult,
): RuntimeAttachmentEntry[] {
  const instructions = buildInstructionAnnouncement(
    currentInstructions(contextResult),
    entries,
    runtime.instructionRefreshReason ?? "session_start",
    runtime.unreadableInstructionPaths,
  );
  return [
    ...(instructions ? [instructions] : []),
    ...buildSessionContextAndDate(runtime, entries, sessionContext),
  ];
}

function buildSessionContextAndDate(
  runtime: AgentRuntimeInternal,
  entries: readonly RuntimeMessageEntry[],
  sessionContext?: RuntimeAttachmentEntry,
): RuntimeAttachmentEntry[] {
  const attachments = sessionContext ? [sessionContext] : [];
  const previousDate = lastAnnouncedAttachments(entries).get("date");
  // 日期一律取运行时时钟：context snapshot 的日期在会话起点冻结，跨天 compact 后
  // 剩余历史没有日期公告时，回退到它会先宣告一次过期日期。
  const date = formatLocalIsoDate(runtime.now());
  const initialDate = buildCurrentDateSection(date)!.content;
  const changedDate = buildDateChangeReminderBody(date);
  if (previousDate?.content !== initialDate && previousDate?.content !== changedDate) {
    attachments.push(
      systemReminderAttachmentEntry("date", previousDate ? changedDate : initialDate),
    );
  }
  return attachments;
}

/**
 * compaction 放在 summary 之前的请求前公告：保留段已有的来源不重复，date 也按来源判断。
 */
export function buildCompactLeadingAnnouncements(
  runtime: AgentRuntimeInternal,
  keptEntries: readonly RuntimeMessageEntry[],
  sessionContext?: RuntimeAttachmentEntry,
  instructionSource: ContextBuildResult | undefined = runtime.latestContextBuildResult,
): RuntimeAttachmentEntry[] {
  const kept = lastAnnouncedAttachments(keptEntries);
  const current = announcedInstructionFiles(keptEntries)
    ? undefined
    : currentInstructions(instructionSource);
  return [
    ...(current ? [fullInstructionAttachment(current)] : []),
    ...buildSessionContextAndDate(runtime, keptEntries, sessionContext).filter(
      (entry) => !kept.has(entry.metadata.source),
    ),
  ];
}

/**
 * compaction 重述环境、模型、output style 指令与回复语言：
 * 保留段已有完整环境块或同类公告时不重复；否则取 compact 前最近一次公告。
 * 历史里没有时不重述，由下一次请求的输入附件收集补上。
 * 最近一次 output style 公告是重置时不重述。compaction 不向 Host 读回复语言。
 */
export function restateContextAfterCompact(
  runtime: AgentRuntimeInternal,
  preCompactEntries: readonly RuntimeMessageEntry[],
  keptEntries: readonly RuntimeMessageEntry[],
): RuntimeAttachmentEntry[] {
  return [
    ...(announcesEnvironment(runtime.latestContextBuildResult)
      ? restateEnvironmentAndModel(preCompactEntries, keptEntries, runtime.config.workMode)
      : []),
    ...restateLatestAnnouncements(preCompactEntries, keptEntries),
  ];
}

function restateEnvironmentAndModel(
  preCompactEntries: readonly RuntimeMessageEntry[],
  keptEntries: readonly RuntimeMessageEntry[],
  workMode?: import("@tcode/shared").WorkMode,
): RuntimeAttachmentEntry[] {
  const attachments: RuntimeAttachmentEntry[] = [];
  if (!keptEntries.some((entry) => environmentOf(entry)?.full)) {
    const snapshot = preCompactEntries.map(environmentOf).findLast(Boolean)?.snapshot;
    const announcement =
      snapshot && buildEnvironmentAnnouncement(snapshot, undefined, false, workMode);
    if (announcement) attachments.push(environmentAttachment(announcement));
  }
  const latestModel = lastAnnouncedAttachments(preCompactEntries).get("model");
  if (latestModel && !lastAnnouncedAttachments(keptEntries).has("model")) {
    attachments.push(systemReminderAttachmentEntry("model", latestModel.content));
  }
  return attachments;
}

function environmentOf(entry: RuntimeMessageEntry | undefined) {
  return entry?.kind === "attachment" && entry.metadata.source === "environment"
    ? entry.metadata.environment
    : undefined;
}

/** 历史中最近一次环境公告的快照。 */
export function latestAnnouncedEnvironment(entries: readonly RuntimeMessageEntry[]) {
  return environmentOf(lastAnnouncedAttachments(entries).get("environment"))?.snapshot;
}

// output style 指令与回复语言：保留段没有同类公告时，按顺序重述 compact 前最近一次；
// 最近一次是该来源自己的重置 / 清除公告时不重述。
const RESTATED_SOURCES = [
  ["output_style_instructions", OUTPUT_STYLE_RESET_REMINDER],
  ["language", LANGUAGE_CLEARED_REMINDER],
] as const;

function restateLatestAnnouncements(
  preCompactEntries: readonly RuntimeMessageEntry[],
  keptEntries: readonly RuntimeMessageEntry[],
): RuntimeAttachmentEntry[] {
  const kept = lastAnnouncedAttachments(keptEntries);
  const previous = lastAnnouncedAttachments(preCompactEntries);
  return RESTATED_SOURCES.flatMap(([source, sentinel]) => {
    const latest = previous.get(source);
    return latest && !kept.has(source) && latest.content !== sentinel
      ? [systemReminderAttachmentEntry(source, latest.content)]
      : [];
  });
}

/** 历史中最近一次回复语言公告的语言（已转义，标题生成用）；没有公告或最近一次是清除时为 undefined。 */
export function latestAnnouncedLanguage(
  entries: readonly RuntimeMessageEntry[],
): string | undefined {
  const latest = lastAnnouncedAttachments(entries).get("language");
  return latest && languageOfReminderBody(latest.content);
}

export async function persistAnnouncements(
  runtime: AgentRuntimeInternal,
  state: TurnRequestState,
  attachments: readonly RuntimeAttachmentEntry[],
  traceContext: TraceContext,
  model?: Model,
): Promise<void> {
  for (const entry of attachments) {
    // 持久化成功才算已宣告；同一历史同时负责恢复、去重和 provider 投影。
    // 与运行时公告、compaction 附件同一种隐藏提醒记录：不写顶层 source，
    // 旧版本 App 按封闭列表校验该字段，新值会让它拒绝整个会话。
    // 隐藏提醒不是对话消息，不移动对话指针（compaction 覆盖边界、timeline 锚点读它）。
    const persisted = await persistRuntimeReminderMessage.call(runtime, entry, traceContext, {
      model,
      anchor: buildProjectionAnchor(traceContext, "synthetic"),
    });
    commitTurnRequestEntries(runtime, state, [persisted]);
  }
}
