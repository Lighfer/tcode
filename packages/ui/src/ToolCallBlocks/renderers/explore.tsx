import { extractPlanStepsFromToolInput, extractPlanStepsFromToolOutput } from "@tcode/shared";
import type { TCodePlanStep } from "@tcode/shared";
import { getExecuteSecondaryText } from "@/ToolCallBlocks/renderers/execute.js";
import { buildReadSummary, ReadFileChip } from "@/ToolCallBlocks/renderers/read.js";
import { getWebFetchPrimaryText } from "@/ToolCallBlocks/renderers/web-fetch.js";
import { getSearchPrimaryText } from "@/ToolCallBlocks/renderers/search.js";
import { resolveToolCallIdentity } from "@/lib/toolIdentity.js";
import type { ToolCallBlockRenderContext } from "@/ToolCallBlocks/shared.js";
import { type ReactNode } from "react";
import type { TaskChatToolCallTreeNode } from "@/lib/toolCallTree.js";

type IntlLike = {
  formatMessage: (descriptor: { id: string }, values?: Record<string, string>) => string;
};

type AgentChildSummary = {
  animationKey: string;
  primaryText: ReactNode;
  secondaryText?: ReactNode;
  title?: string;
};

function getChildActionKindLabel(
  intl: IntlLike,
  family: ReturnType<typeof resolveToolCallIdentity>["family"],
) {
  switch (family) {
    case "search":
      return intl.formatMessage({ id: "chat.toolCall.kind.search" });
    case "web-fetch":
      return intl.formatMessage({ id: "chat.toolCall.webFetch.fetching" });
    case "file-read":
      return intl.formatMessage({ id: "chat.toolCall.read.reading" });
    case "shell":
      return intl.formatMessage({ id: "chat.toolCall.execute.running" });
    case "file-write":
      return intl.formatMessage({ id: "chat.toolCall.edit.editing" });
    case "todo":
      return intl.formatMessage({ id: "chat.toolCall.kind.todo" });
    default:
      return null;
  }
}

function formatChildPrimaryText(actionKindLabel: string | null, content: ReactNode): ReactNode {
  if (!actionKindLabel) {
    return content;
  }

  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="shrink-0 font-medium text-foreground-subtlest">{actionKindLabel}</span>
      <span className="min-w-0 truncate">{content}</span>
    </span>
  );
}

function readTodoPlanFromToolCall(
  toolCall: ToolCallBlockRenderContext["toolCallNode"]["toolCall"],
): TCodePlanStep[] | null {
  const inputSteps = extractPlanStepsFromToolInput({
    kind: toolCall.kind ?? undefined,
    title: toolCall.title ?? undefined,
    input: toolCall.input,
  });
  if (inputSteps && inputSteps.length > 0) {
    return inputSteps;
  }

  const outputSteps = extractPlanStepsFromToolOutput({
    kind: toolCall.kind ?? undefined,
    title: toolCall.title ?? undefined,
    output: toolCall.output,
  });
  return outputSteps && outputSteps.length > 0 ? outputSteps : null;
}

function getTodoChildSummary(
  intl: IntlLike,
  childToolCall: ToolCallBlockRenderContext["toolCallNode"]["toolCall"],
): AgentChildSummary | null {
  const plan = readTodoPlanFromToolCall(childToolCall);
  if (!plan || plan.length === 0) {
    return {
      animationKey: `todo:${childToolCall.toolId}:updating`,
      primaryText: intl.formatMessage({ id: "chat.toolCall.todo.updating" }),
    };
  }

  const completedCount = plan.filter((step) => step.status === "completed").length;
  const activeStep =
    plan.find((step) => step.status === "in_progress") ??
    plan.find((step) => step.status !== "completed");
  const isComplete = completedCount === plan.length;
  const actionKindLabel = intl.formatMessage({
    id: isComplete ? "chat.toolCall.todo.updated" : "chat.toolCall.todo.updating",
  });
  const progressText = `${completedCount}/${plan.length}`;
  const primaryText = (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="shrink-0">{progressText}</span>
      {activeStep?.title ? <span className="min-w-0 truncate">{activeStep.title}</span> : null}
    </span>
  );

  return {
    animationKey: `todo:${childToolCall.toolId}:${completedCount}:${plan.length}:${activeStep?.id ?? "none"}:${activeStep?.title ?? ""}`,
    primaryText: formatChildPrimaryText(actionKindLabel, primaryText),
    title: activeStep?.title ? `${actionKindLabel} ${progressText} ${activeStep.title}` : undefined,
  };
}

function getLatestAgentChildSummary(
  intl: IntlLike,
  childToolCall: ToolCallBlockRenderContext["toolCallNode"]["toolCall"],
  context: ToolCallBlockRenderContext,
  options: { includeChildActionKindLabel?: boolean } = {},
): AgentChildSummary | null {
  const childIdentity = resolveToolCallIdentity(childToolCall);
  const actionKindLabel =
    options.includeChildActionKindLabel === true
      ? getChildActionKindLabel(intl, childIdentity.family)
      : null;

  if (childIdentity.family === "todo") {
    return getTodoChildSummary(intl, childToolCall);
  }

  if (childIdentity.family === "file-read") {
    const readSummary = buildReadSummary(childToolCall);
    if (!readSummary) {
      return null;
    }

    const viewerSource =
      readSummary.path.length > 0
        ? {
            type: "file" as const,
            title: readSummary.fileName,
            path: readSummary.path,
          }
        : null;
    const canOpenPreview = Boolean(
      viewerSource && (context.onOpenCodeViewer || context.onOpenFileLink),
    );
    const openFilePreview = () => {
      if (viewerSource && context.onOpenCodeViewer) {
        context.onOpenCodeViewer(viewerSource);
        return;
      }

      if (readSummary.path) {
        context.onOpenFileLink?.({
          path: readSummary.path,
          label: readSummary.fileName,
          workspacePath: context.workspacePath,
        });
      }
    };

    return {
      animationKey: `read:${readSummary.path}:${readSummary.fileName}`,
      primaryText: formatChildPrimaryText(
        actionKindLabel,
        <ReadFileChip summary={readSummary} clickable={canOpenPreview} onClick={openFilePreview} />,
      ),
      title: readSummary.path,
    };
  }

  if (childIdentity.family === "search") {
    const searchText = getSearchPrimaryText(intl, childToolCall.input);
    return {
      animationKey: `search:${searchText}`,
      primaryText: formatChildPrimaryText(
        actionKindLabel,
        <span className="truncate">{searchText}</span>,
      ),
      title: searchText,
    };
  }

  if (childIdentity.family === "web-fetch") {
    const fetchUrl = getWebFetchPrimaryText(childToolCall.input);
    if (!fetchUrl) return null;
    return {
      animationKey: `web-fetch:${fetchUrl}`,
      primaryText: formatChildPrimaryText(
        actionKindLabel,
        <span className="truncate">{fetchUrl}</span>,
      ),
      title: fetchUrl,
    };
  }

  if (childIdentity.family === "shell") {
    const commandText = getExecuteSecondaryText(childToolCall.input);
    const fallbackTitle = childToolCall.title?.trim() ?? "";
    const text = commandText ?? fallbackTitle;
    if (!text) {
      return null;
    }

    return {
      animationKey: `shell:${text}`,
      primaryText: formatChildPrimaryText(
        actionKindLabel,
        <code className="truncate">{text}</code>,
      ),
      title: text,
    };
  }

  const fallbackText = childToolCall.title?.trim() || childToolCall.kind;
  if (!fallbackText) {
    return null;
  }

  return {
    animationKey: `other:${childToolCall.toolId}:${fallbackText}`,
    primaryText: formatChildPrimaryText(
      actionKindLabel,
      <span className="truncate">{fallbackText}</span>,
    ),
    title: fallbackText,
  };
}

export function getLatestAgentChildSummaryFromChildren(
  intl: IntlLike,
  childToolCalls: readonly TaskChatToolCallTreeNode[],
  context: ToolCallBlockRenderContext,
  options: { includeChildActionKindLabel?: boolean } = {},
): AgentChildSummary | null {
  for (let index = childToolCalls.length - 1; index >= 0; index -= 1) {
    const childToolCall = childToolCalls[index]?.toolCall;
    if (!childToolCall) {
      continue;
    }

    const summary = getLatestAgentChildSummary(intl, childToolCall, context, options);
    if (summary) {
      return summary;
    }
  }

  return null;
}
