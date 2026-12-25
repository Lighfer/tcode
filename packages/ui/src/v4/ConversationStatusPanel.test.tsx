import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BackgroundWorkSummary,
  SubagentProjectionState,
  TurnHeaderRow,
  WorkflowRunState,
} from "@tcode/shared/tcode-protocol-v4";
import type { ConversationRowRenderContext } from "@/v4/conversationRowContext.js";
import type { ConversationStatusPanelProps } from "@/v4/ConversationStatusPanel.js";

register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
  if (/\\.(png|svg|jpe?g|webp|gif)$/.test(url)) {
    return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,";' };
  }
  if (url.endsWith(".css")) {
    return { format: "module", shortCircuit: true, source: "export {};" };
  }
  return nextLoad(url, context);
}`,
  )}`,
);

const { TCodeIntlProvider } = await import("@/i18n/IntlProvider.js");
const { ConversationStatusPanel } = await import("@/v4/ConversationStatusPanel.js");
const { TooltipProvider } = await import("@/components/ui/tooltip.js");

type EndedSubagent = NonNullable<SubagentProjectionState["ended"]>[number];

const LONG_TITLE = "超长活动标题".repeat(30);

function bashWork(overrides: Partial<BackgroundWorkSummary> = {}): BackgroundWorkSummary {
  return {
    workId: "bash-fresh",
    kind: "bash",
    title: "Fresh bash",
    status: "resultPending",
    startedAt: 1_000,
    endedAt: 2_000,
    anchorRowId: null,
    ...overrides,
  };
}

function endedSubagent(overrides: Partial<EndedSubagent> = {}): EndedSubagent {
  return {
    childSessionId: "fresh-success",
    agentId: "agent-fresh-success",
    subagentType: "Explore",
    title: "Fresh success",
    summary: "Fresh result",
    status: "success",
    startedAt: 1_000,
    endedAt: 2_000,
    ...overrides,
  };
}

function workflowRun(overrides: Partial<WorkflowRunState> = {}): WorkflowRunState {
  return {
    runId: "workflow-fresh",
    toolCallId: "tool-workflow",
    status: "errored",
    error: "workflow failed",
    usage: { spentTokens: 0, nodesUsed: 0 },
    actors: [],
    nodes: [],
    lastEventSequence: 1,
    ...overrides,
  };
}

const latestFileChanges: TurnHeaderRow = {
  rowId: 10,
  turnId: "turn-1",
  entityId: "message-1",
  createdAt: 1_000,
  createdAtSeq: 1,
  kind: "turnHeader",
  origin: "userInput",
  executionKind: "agent",
  state: "completedSuccess",
  startedAt: 1_000,
  endedAt: 2_000,
  fileChanges: {
    version: 2,
    files: 2,
    additions: 3,
    deletions: 1,
    state: "active",
  },
};

const fileChangesContext = {
  workspacePath: "/repo",
  workspaceIdentity: "remote:ssh:dev:/repo",
  workspaceRemoteSessionId: "remote-session-1",
  logEpoch: "epoch-1",
  sessionId: "session-1",
  theme: "light",
} as unknown as ConversationRowRenderContext;

function renderPanel(overrides: Partial<ConversationStatusPanelProps> = {}): string {
  return renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(TCodeIntlProvider, {
        initialLocale: "en-US",
        children: createElement(ConversationStatusPanel, {
          workspacePath: "/repo",
          backgroundWorks: [
            bashWork({ workId: "bash-running", title: "Running bash", status: "running" }),
            bashWork(),
            bashWork({ workId: "bash-old", title: "Old bash", endedAt: 1_500 }),
          ],
          runningSubagents: [],
          endedSubagents: [
            endedSubagent({ childSessionId: "old-agent", title: LONG_TITLE, endedAt: 500 }),
            endedSubagent({
              childSessionId: "fresh-failed",
              title: "Failed agent",
              status: "failed",
              endedAt: 2_000,
            }),
            endedSubagent(),
          ],
          workflowRuns: [
            workflowRun({
              runId: "workflow-running",
              toolCallId: "tool-running",
              status: "running",
              error: undefined,
            }),
            workflowRun({
              runId: "workflow-old",
              toolCallId: "tool-old",
              status: "completed",
              error: undefined,
            }),
            workflowRun({ error: LONG_TITLE }),
          ],
          activitySummaryDismissed: {
            at: 800,
            workIds: ["bash-old"],
            subagentIds: ["old-agent"],
            workflowRunIds: ["workflow-old"],
          },
          activityAvatarDismissed: {
            at: 800,
            workIds: ["bash-old"],
            subagentIds: ["old-agent"],
            workflowRunIds: ["workflow-old"],
          },
          completedActivityCount: 1,
          endedSubagentCount: 2,
          endedWorkflowRunCount: 1,
          parentSessionId: "session-1",
          agentSectionOpen: true,
          onOpenSubagentDirectory: () => {},
          onOpenWorkflowRunDirectory: () => {},
          latestFileChanges,
          fileChangesContext,
          summaryPanelVariantOverride: "panel",
          ...overrides,
        }),
      }),
    ),
  );
}

test("1920×1080 宽屏布局展示活动失败汇总、已结束结果与文件变更入口", () => {
  const html = renderPanel({ layoutMode: "inline" });

  assert.match(html, /data-display-mode="panel"/u);
  assert.match(html, /data-activity-status="running,failed"/u);
  assert.match(html, /data-failed-count="2"/u);
  assert.match(html, /data-activity-result="failed"/u);
  assert.match(html, /data-activity-summary-state="running"/u);
  assert.match(html, /data-activity-summary-state="failed"/u);
  assert.match(html, /w-80 max-w-\[calc\(100cqw-2rem\)\]/u);
  assert.match(html, /overflow-x-hidden/u);
  assert.match(html, /data-testid="activity-summary"[^>]*class="[^"]*flex-wrap[^"]*"/u);

  assert.match(html, /data-activity-id="agent:fresh-success"/u);
  assert.match(html, /data-activity-id="agent:fresh-failed"/u);
  assert.match(html, /data-activity-id="workflow:workflow-fresh"/u);
  assert.match(html, /data-activity-id="bash:bash-fresh"/u);
  assert.doesNotMatch(html, /data-activity-id="agent:old-agent"/u);
  assert.doesNotMatch(html, /data-activity-id="workflow:workflow-old"/u);
  assert.doesNotMatch(html, /data-activity-id="bash:bash-old"/u);
  assert.match(html, /line-clamp-2/u);
  assert.match(html, /data-testid="workflow-run-directory-trigger"/u);
  assert.match(html, />Ended<\/span>/u);

  assert.match(html, /data-testid="status-latest-file-changes"/u);
  assert.match(html, /data-testid="status-git-heading"/u);
  assert.match(html, /data-testid="status-git-view-all"/u);
  assert.match(html, /Most recent file changes/u);
});

test("窄桌面 auto 与 mini 布局保留容器上限、换行与活动状态属性", () => {
  const narrowOverrides = {
    workflowRuns: [workflowRun({ runId: "workflow-fresh" })],
  } satisfies Partial<ConversationStatusPanelProps>;
  const autoHtml = renderPanel({
    layoutMode: "auto",
    summaryPanelVariantOverride: null,
    ...narrowOverrides,
  });
  assert.match(autoHtml, /data-display-mode="auto"/u);
  assert.match(autoHtml, /max-w-\[min\(20rem,calc\(100cqw-2rem\)\)\]/u);
  assert.match(autoHtml, /@min-\[1280px\]\/conversation:hidden/u);
  assert.match(autoHtml, /data-activity-summary-state="running"/u);
  assert.match(autoHtml, /data-activity-summary-state="failed"/u);

  const miniHtml = renderPanel({
    layoutMode: "auto",
    summaryPanelVariantOverride: "mini",
    ...narrowOverrides,
  });
  assert.match(miniHtml, /data-state="collapsed"/u);
  assert.match(miniHtml, /data-display-mode="mini"/u);
  assert.match(miniHtml, /max-w-\[min\(20rem,calc\(100cqw-2rem\)\)\]/u);
  assert.match(miniHtml, /whitespace-nowrap/u);
  assert.match(miniHtml, /min-w-0 truncate/u);
  assert.match(miniHtml, /data-activity-summary-state="running"/u);
  assert.match(miniHtml, /data-activity-summary-state="failed"/u);
});

test("仅有最近文件变更摘要时也渲染文件变更入口", () => {
  const onlyLatestChanges = {
    backgroundWorks: [],
    runningSubagents: [],
    endedSubagents: [],
    workflowRuns: [],
    activitySummaryDismissed: undefined,
    activityAvatarDismissed: undefined,
    completedActivityCount: 0,
    endedSubagentCount: 0,
    endedWorkflowRunCount: 0,
    gitSummary: null,
    goal: null,
    plan: null,
  } satisfies Partial<ConversationStatusPanelProps>;

  const panelHtml = renderPanel(onlyLatestChanges);
  assert.match(panelHtml, /data-testid="status-latest-file-changes"/u);
  assert.match(panelHtml, /Most recent file changes/u);

  const autoHtml = renderPanel({
    ...onlyLatestChanges,
    layoutMode: "auto",
    summaryPanelVariantOverride: null,
  });
  const miniHtml = renderPanel({
    ...onlyLatestChanges,
    layoutMode: "auto",
    summaryPanelVariantOverride: "mini",
  });
  for (const html of [autoHtml, miniHtml]) {
    assert.match(
      html,
      /<button[^>]*aria-label="Expand status"[^>]*>[\s\S]*?Changes[\s\S]*?\+3[\s\S]*?-1[\s\S]*?<\/button>/u,
    );
  }
});
