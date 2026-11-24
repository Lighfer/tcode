import { XIcon, SquareIcon } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { SUBAGENT_WORKFLOW_COLOR } from "@/lib/subagentColors.js";
import {
  agentColor as workflowAgentColor,
  WorkflowAgentFace,
} from "@/components/workflow-timeline/WorkflowAgentFace.js";
import { useSubagentsContextStore } from "@/store/subagentsContextStore.js";
import { useSubagentsStore } from "@/store/subagentsStore.js";
import { ToolSnapshotFieldNotice } from "@/ToolCallBlocks/ToolSnapshotFieldNotice.js";
import { ToolLayout } from "../ToolLayout.js";
import type { ToolCallBlockRenderContext } from "../shared.js";
import { getLatestAgentChildSummaryFromChildren } from "@/ToolCallBlocks/renderers/explore.js";
import { AgentPromptSection } from "./agentPromptSection.js";
import {
  AgentActivitySection,
  AgentChildToolList,
  BackgroundAgentProcessSection,
} from "./agentSections.js";
import {
  formatAgentMessage,
  getAgentColor,
  getAgentKindLabel,
  getAgentActivityContent,
  getAgentPrimaryText,
  getAgentPrompt,
  readBackgroundAgentInfo,
} from "./agentHelpers.js";

function AgentNameText({ name }: { name: string }) {
  return (
    <span
      data-summary-preserve-color
      className="inline-flex max-w-36 items-center truncate text-ui-base font-normal leading-[1.5]"
      title={name}
    >
      {name.replace(/-/g, " ").replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())}
    </span>
  );
}

function normalizeAgentLookupValue(value: string): string {
  return value.trim().toLowerCase();
}

export function AgentToolCallBlock(context: ToolCallBlockRenderContext) {
  const { intl } = useTCodeIntl();
  const { toolCall, childToolCalls } = context.toolCallNode;
  const prompt = getAgentPrompt(toolCall);
  const fallbackLabel = formatAgentMessage(intl, "chat.toolCall.agent.fallback", "SubAgent");
  const primaryText = getAgentPrimaryText(toolCall, fallbackLabel);
  const agentName = getAgentKindLabel(toolCall, "", context.authoritativeAgentType);
  const configuredAgentsFromContext = useSubagentsContextStore((state) => {
    const candidates = Object.values(state.contexts).filter(
      (candidate) => candidate.workspacePath === context.workspacePath && candidate.loaded,
    );
    // 同一 remote path 可能对应多个 workspaceIdentity；缺少 identity 时宁可回退默认色，
    // 也不能猜一个桶并把另一远端 workspace 的 Agent 配置串进来。
    return candidates.length === 1 ? candidates[0]?.agents : undefined;
  });
  const configuredAgentsFromHook = useSubagentsStore((state) => state.agents);
  const configuredAgents =
    configuredAgentsFromContext && configuredAgentsFromContext.length > 0
      ? configuredAgentsFromContext
      : configuredAgentsFromHook.length > 0
        ? configuredAgentsFromHook
        : useSubagentsStore.getState().agents;
  const configuredAgentColor = useMemo(() => {
    const lookupName = normalizeAgentLookupValue(agentName);
    if (!lookupName) {
      return undefined;
    }
    return configuredAgents.find((agent) => {
      const name = normalizeAgentLookupValue(agent.name);
      const id = normalizeAgentLookupValue(agent.id);
      return name === lookupName || id === lookupName;
    })?.color;
  }, [agentName, configuredAgents]);
  const configuredColor = configuredAgentColor ?? getAgentColor(toolCall);
  const identityColor = configuredColor
    ? SUBAGENT_WORKFLOW_COLOR[configuredColor]
    : agentName
      ? workflowAgentColor(undefined, agentName)
      : undefined;
  // 通用中文占位名散列会命中红色，误导为异常；身份未就绪时用中性头像和正文色，不按翻译文案取色。
  const faceColor = identityColor ?? "var(--color-foreground-subtle)";
  // 头像只读取父工具状态；停止使用中性等待表情，不能误报为成功。
  const faceStatus =
    toolCall.status === "pending"
      ? "pending"
      : context.isRunning
        ? "running"
        : toolCall.status === "completed"
          ? "done"
          : toolCall.status === "failed"
            ? "failed"
            : "pending";
  // 使用块级 flex，避免 kindDetail 行盒的基线留白使头像与名称高于描述。
  const agentNameDetail = (
    <span
      className="flex items-center gap-2"
      style={{ color: identityColor ?? "var(--color-foreground)" }}
    >
      {context.showIcon !== false ? (
        <WorkflowAgentFace
          avatarIndex={undefined}
          name={agentName || fallbackLabel}
          color={faceColor}
          status={faceStatus}
          showCompletionMark={faceStatus === "done"}
          className="size-4 min-h-4! min-w-4!"
        />
      ) : null}
      <AgentNameText name={agentName || fallbackLabel} />
    </span>
  );
  // Agent 父块的完成/进行中边界只由父 Agent tool 决定。
  // 子 tool 是展开区明细，不能反向续住父块运行态，否则父 Agent completed 后
  // 仍会显示渐变和子工具摘要，和协议里的父工具生命周期不一致。
  const isAgentVisuallyRunning = context.isRunning;
  const collapsedChildSummary = isAgentVisuallyRunning
    ? getLatestAgentChildSummaryFromChildren(intl, childToolCalls, context, {
        includeChildActionKindLabel: true,
      })
    : null;
  const backgroundAgentInfo = readBackgroundAgentInfo(toolCall);
  const activityContent = getAgentActivityContent(toolCall);
  const activityThought = toolCall.thought?.trim();
  // Agent 块和它内部的子工具都已经通过层级表达了来源，
  // 继续显示子智能体来源 badge 会制造重复噪音。
  const sourceLabel = undefined;
  // 名称和摘要各自兜底会产生“SubAgent SubAgent”；等待时用状态替换重复摘要，并移除末尾重复状态。
  const hasDuplicateSummary = primaryText.trim() === (agentName || fallbackLabel).trim();
  const showPendingInSummary = hasDuplicateSummary && toolCall.status === "pending";
  const summaryText = hasDuplicateSummary
    ? showPendingInSummary
      ? context.statusLabel
      : ""
    : primaryText;
  const collapsedPrimaryText = useMemo(
    () =>
      summaryText ? <span className="truncate text-foreground-subtlest">{summaryText}</span> : null,
    [summaryText],
  );
  const expandedPrimaryText = collapsedPrimaryText;
  const summaryAction = useMemo(
    () =>
      context.agentSummaryAction
        ? {
            ...context.agentSummaryAction,
            ariaLabel: formatAgentMessage(
              intl,
              "chat.toolCall.agent.openInSidePane",
              "Open on the right",
            ),
          }
        : undefined,
    [context.agentSummaryAction, intl],
  );
  const renderContent = useCallback(
    () => (
      <div className="ml-2 space-y-3 border-border border-l pl-3.5">
        {backgroundAgentInfo ? (
          <BackgroundAgentProcessSection
            outputFile={backgroundAgentInfo.outputFile}
            hasActivity={Boolean(activityContent || activityThought)}
            isRunning={isAgentVisuallyRunning}
            status={toolCall.status}
          />
        ) : null}
        {prompt ? (
          <AgentPromptSection
            prompt={prompt}
            workspacePath={context.workspacePath}
            theme={context.theme}
            codePreviewSettings={context.codePreviewSettings}
            onOpenCodeViewer={context.onOpenCodeViewer}
            onOpenFileLink={context.onOpenFileLink}
            onOpenBrowserUrl={context.onOpenBrowserUrl}
          />
        ) : null}
        {activityThought ? (
          <AgentActivitySection
            label={formatAgentMessage(intl, "chat.toolCall.agent.thought", "Agent thought")}
            content={activityThought}
            workspacePath={context.workspacePath}
            theme={context.theme}
            codePreviewSettings={context.codePreviewSettings}
            onOpenCodeViewer={context.onOpenCodeViewer}
            onOpenFileLink={context.onOpenFileLink}
            onOpenBrowserUrl={context.onOpenBrowserUrl}
          />
        ) : null}
        {activityContent ? (
          <AgentActivitySection
            label={formatAgentMessage(intl, "chat.toolCall.agent.output", "Agent output")}
            content={activityContent}
            workspacePath={context.workspacePath}
            theme={context.theme}
            codePreviewSettings={context.codePreviewSettings}
            onOpenCodeViewer={context.onOpenCodeViewer}
            onOpenFileLink={context.onOpenFileLink}
            onOpenBrowserUrl={context.onOpenBrowserUrl}
          />
        ) : null}
        <AgentChildToolList
          childToolCalls={childToolCalls}
          workspacePath={context.workspacePath}
          theme={context.theme}
          codePreviewSettings={context.codePreviewSettings}
          onOpenCodeViewer={context.onOpenCodeViewer}
          onOpenFileLink={context.onOpenFileLink}
          onOpenBrowserUrl={context.onOpenBrowserUrl}
          onOpenAutomationsMain={context.onOpenAutomationsMain}
          onLoadFullToolCallFields={context.onLoadFullToolCallFields}
        />
      </div>
    ),
    [
      activityContent,
      activityThought,
      backgroundAgentInfo,
      childToolCalls,
      context.codePreviewSettings,
      context.onLoadFullToolCallFields,
      context.onOpenBrowserUrl,
      context.onOpenCodeViewer,
      context.onOpenFileLink,
      context.theme,
      context.workspacePath,
      intl,
      isAgentVisuallyRunning,
      prompt,
      toolCall.status,
    ],
  );

  return (
    <>
      <ToolLayout
        toolId={toolCall.toolId}
        icon={null}
        showIcon={false}
        canToggle={false}
        forceOpen={false}
        summaryAction={summaryAction}
        // 产品边界：Agent/Task 在父对话中只保留单行摘要；完整 child timeline 统一从
        // 右侧 tab / 手机抽屉查看，因此这里既不自动展开，也不提供手动展开入口。
        kindLabel={null}
        expandedKindLabel={null}
        kindDetail={agentNameDetail}
        expandedKindDetail={agentNameDetail}
        sourceLabel={sourceLabel}
        autoCollapseOnComplete
        prioritizePrimaryText
        primaryText={
          collapsedChildSummary ? (
            <span className="min-w-0 truncate text-foreground-subtlest">
              {collapsedChildSummary.primaryText}
            </span>
          ) : (
            collapsedPrimaryText
          )
        }
        expandedPrimaryText={expandedPrimaryText}
        secondaryText={
          collapsedChildSummary?.secondaryText ? (
            <span className="min-w-0 truncate text-foreground-subtlest">
              {collapsedChildSummary.secondaryText}
            </span>
          ) : undefined
        }
        expandedSecondaryText={null}
        animateSummaryContent
        disableSummaryContentAnimation={context.disableSummaryContentAnimation}
        summaryContentKey={
          collapsedChildSummary?.animationKey ?? `agent:${toolCall.toolId}:${primaryText}`
        }
        // 运行与完成由行首头像 / 勾区分；仅等待、失败、停止保留状态文字。
        showStatusLabel={!showPendingInSummary && faceStatus !== "running" && faceStatus !== "done"}
        statusIndicator={
          faceStatus === "failed" ? (
            <XIcon aria-hidden className="size-3.5" />
          ) : toolCall.status === "stopped" ? (
            <SquareIcon aria-hidden className="size-3.5" />
          ) : undefined
        }
        statusLabel={context.statusLabel}
        statusTooltip={toolCall.status === "failed" ? context.errorText : undefined}
        showFailureStatus={toolCall.status === "failed"}
        isRunning={isAgentVisuallyRunning}
        title={collapsedChildSummary?.title ?? primaryText}
        expandedTitle={primaryText}
        renderContent={renderContent}
      />
      <ToolSnapshotFieldNotice
        refs={toolCall.snapshotRefs ?? []}
        onLoadFullToolCallFields={
          context.onLoadFullToolCallFields
            ? () => context.onLoadFullToolCallFields?.(toolCall.toolId)
            : undefined
        }
      />
    </>
  );
}
