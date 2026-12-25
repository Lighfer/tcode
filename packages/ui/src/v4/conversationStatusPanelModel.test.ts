import assert from "node:assert/strict";
import test from "node:test";
import type { GitRepositorySummary } from "@tcode/shared";
import type {
  BackgroundWorkSummary,
  PlanState,
  SubagentProjectionState,
  ToolCallRow,
  WorkflowRunState,
} from "@tcode/shared/tcode-protocol-v4";
import {
  buildConversationStatusPanelModel,
  type ConversationStatusPanelRunningSubagent,
} from "./conversationStatusPanelModel.js";

type EndedSubagent = NonNullable<SubagentProjectionState["ended"]>[number];

function bashWork(overrides: Partial<BackgroundWorkSummary> = {}): BackgroundWorkSummary {
  return {
    workId: "bash-1",
    kind: "bash",
    title: "Bash",
    status: "running",
    startedAt: 1_000,
    anchorRowId: null,
    ...overrides,
  };
}

function runningSubagent(
  overrides: Partial<ConversationStatusPanelRunningSubagent> = {},
): ConversationStatusPanelRunningSubagent {
  return {
    childSessionId: "child-running",
    agentId: "agent-running",
    subagentType: "Explore",
    title: "Inspect",
    status: "running",
    startedAt: 1_000,
    ...overrides,
  };
}

function endedSubagent(overrides: Partial<EndedSubagent> = {}): EndedSubagent {
  return {
    childSessionId: "child-ended",
    agentId: "agent-ended",
    subagentType: "Explore",
    title: "Inspect",
    status: "success",
    endedAt: 2_000,
    ...overrides,
  };
}

function workflowRun(overrides: Partial<WorkflowRunState> = {}): WorkflowRunState {
  return {
    runId: "workflow-1",
    status: "running",
    usage: { spentTokens: 0, nodesUsed: 0 },
    actors: [],
    nodes: [],
    lastEventSequence: 1,
    ...overrides,
  };
}

function gitSummary(): GitRepositorySummary {
  return {
    workspacePath: "/repo",
    repoRoot: "/repo",
    workspaceInRepoPath: "",
    autoRefreshWatchPaths: [],
    branchName: "main",
    trackingBranchName: "origin/main",
    headRefType: "branch",
    ahead: 1,
    behind: 0,
    isDirty: true,
    isGitAvailable: true,
    isRepository: true,
  };
}

function plan(): PlanState {
  return {
    updatedAt: 1_000,
    items: [
      { id: "plan-1", content: "保留本地计划", status: "inProgress" },
      { id: "plan-2", content: "验证状态区", status: "completed" },
    ],
  };
}

function sessionPlanRow(): ToolCallRow {
  return {
    rowId: 1,
    turnId: "turn-1",
    createdAt: 1_000,
    createdAtSeq: 1,
    kind: "toolCall",
    toolCallId: "tool-plan",
    toolName: "ExitPlanMode",
    status: "success",
    inputText: "",
    input: { plan: "# 本地计划\n- 保留 sessionPlans" },
  };
}

test("活动模型区分仅运行、运行中带失败与无失败完成", () => {
  const runningOnly = buildConversationStatusPanelModel({
    backgroundWorks: [bashWork()],
    runningSubagents: [runningSubagent()],
    workflowRuns: [workflowRun()],
  });
  assert.equal(runningOnly.activitySummaryState, "running");
  assert.deepEqual(runningOnly.activityStatuses, [{ status: "running", count: 3 }]);
  assert.equal(runningOnly.failedCount, 0);
  assert.equal(runningOnly.activityPhase, "running");
  assert.equal(runningOnly.hasCompletedResult, false);
  assert.equal(runningOnly.hasFinishedResult, false);
  assert.equal(runningOnly.completedActivityCount, 0);

  const runningWithFailure = buildConversationStatusPanelModel({
    backgroundWorks: [
      bashWork(),
      bashWork({ workId: "bash-failed", status: "failed", endedAt: 2_000 }),
    ],
    runningSubagents: [runningSubagent()],
    workflowRuns: [workflowRun(), workflowRun({ runId: "workflow-failed", status: "errored" })],
  });
  assert.equal(runningWithFailure.activitySummaryState, "running");
  assert.deepEqual(runningWithFailure.activityStatuses, [
    { status: "running", count: 3 },
    { status: "failed", count: 2 },
  ]);
  assert.equal(runningWithFailure.failedCount, 2);
  assert.equal(runningWithFailure.activityResult, "failed");
  assert.equal(runningWithFailure.activityPhase, "running");

  const completed = buildConversationStatusPanelModel({
    backgroundWorks: [bashWork({ status: "resultPending", endedAt: 2_000 })],
    endedSubagents: [endedSubagent()],
    workflowRuns: [workflowRun({ status: "completed" })],
    completedActivityCount: 2,
  });
  assert.equal(completed.activitySummaryState, "completed");
  assert.deepEqual(completed.activityStatuses, [{ status: "completed", count: 3 }]);
  assert.equal(completed.activityResult, "completed");
  assert.equal(completed.activityPhase, "finished");
  assert.equal(completed.failedCount, 0);
  assert.equal(completed.completedActivityCount, 3);
  assert.equal(completed.finishedCount, 3);
  assert.equal(completed.hasCompletedResult, true);
});

test("活动模型覆盖有失败、完成数未知与仅停止", () => {
  const failedOnly = buildConversationStatusPanelModel({
    backgroundWorks: [bashWork({ status: "failed", endedAt: 2_000 })],
    endedSubagents: [endedSubagent({ status: "failed" })],
    workflowRuns: [workflowRun({ status: "errored" })],
    completedActivityCount: 0,
  });
  assert.equal(failedOnly.activitySummaryState, "completed");
  assert.deepEqual(failedOnly.activityStatuses, [
    { status: "completed", count: 3 },
    { status: "failed", count: 3 },
  ]);
  assert.equal(failedOnly.failedCount, 3);
  assert.equal(failedOnly.activityResult, "failed");
  assert.equal(failedOnly.activityPhase, "finished");

  const unknownCount = buildConversationStatusPanelModel({
    endedSubagents: [
      endedSubagent(),
      endedSubagent({ childSessionId: "failed", status: "failed" }),
    ],
    completedActivityCount: null,
  });
  assert.equal(unknownCount.activitySummaryState, "completed");
  assert.equal(unknownCount.completedActivityCount, null);
  assert.equal(unknownCount.finishedCount, null);
  assert.equal(unknownCount.hasCompletedResult, true);
  assert.equal(unknownCount.failedCount, 1);
  assert.deepEqual(unknownCount.activityStatuses, [
    { status: "completed", count: null },
    { status: "failed", count: 1 },
  ]);

  const stoppedOnly = buildConversationStatusPanelModel({
    endedSubagents: [endedSubagent({ status: "cancelled" })],
    completedActivityCount: 0,
  });
  assert.equal(stoppedOnly.activityStatuses.length, 0);
  assert.equal(stoppedOnly.activitySummaryState, null);
  assert.equal(stoppedOnly.activityResult, "stopped");
  assert.equal(stoppedOnly.activityPhase, "finished");
  assert.equal(stoppedOnly.stoppedCount, 1);
  assert.equal(stoppedOnly.hasFinishedResult, false);
});

test("新输入收起已结束明细后目录入口仍与当前结果共存", () => {
  const actorChild = {
    siteId: "site-a",
    ordinal: 1,
    name: "Worker",
    sessionId: "actor-child",
    status: "completed" as const,
  };
  const model = buildConversationStatusPanelModel({
    backgroundWorks: [
      bashWork({ workId: "bash-old", status: "resultPending", endedAt: 1_500 }),
      bashWork({ workId: "bash-new", status: "resultPending", endedAt: 2_500 }),
    ],
    runningSubagents: [
      runningSubagent({ childSessionId: "actor-child", status: "running" }),
      runningSubagent({ childSessionId: "real-running" }),
    ],
    endedSubagents: [
      endedSubagent({ childSessionId: "child-old", endedAt: 1_000 }),
      endedSubagent({ childSessionId: "child-new", endedAt: 2_500 }),
      endedSubagent({ childSessionId: "actor-child", endedAt: 2_500 }),
    ],
    workflowRuns: [
      workflowRun({ runId: "workflow-old", status: "completed" }),
      workflowRun({ runId: "workflow-new", status: "completed", actors: [actorChild] }),
    ],
    activitySummaryDismissed: {
      at: 2_000,
      workIds: ["bash-old"],
      subagentIds: ["child-old"],
      workflowRunIds: ["workflow-old"],
    },
    activityAvatarDismissed: {
      at: 2_000,
      workIds: ["bash-old"],
      subagentIds: ["child-old"],
      workflowRunIds: ["workflow-old"],
    },
    completedActivityCount: 1,
  });

  assert.deepEqual(
    model.endedSubagents.map((agent) => agent.childSessionId),
    ["child-new"],
  );
  assert.deepEqual(
    model.endedWorkflowRuns.map((run) => run.runId),
    ["workflow-new"],
  );
  assert.deepEqual(
    model.endedBashWorks.map((work) => work.workId),
    ["bash-new"],
  );
  assert.deepEqual(
    model.runningSubagentWorks.map((agent) => agent.childSessionId),
    ["real-running"],
  );
  assert.equal(model.hasDismissedSubagents, true);
  assert.equal(model.hasDismissedWorkflowRuns, true);
  assert.equal(model.failedCount, 0);
  assert.equal(model.completedActivityCount, 2);
  assert.equal(model.activitySummaryState, "running");
  assert.deepEqual(model.activityStatuses, [{ status: "running", count: 1 }]);
});

test("活动模型保留 Git review、SessionPlans 与 Plan 本地分区", () => {
  const model = buildConversationStatusPanelModel({
    workspacePath: "/repo",
    gitSummary: gitSummary(),
    gitDirtyFileCount: 1,
    gitWorktreeChangeSummary: { added: 3, removed: 2 },
    plan: plan(),
    sessionPlans: [sessionPlanRow()],
    workflowRuns: [workflowRun()],
  });
  assert.deepEqual(model.git, {
    branchName: "main",
    headRefType: "branch",
    dirtyFileCount: 1,
    added: 3,
    removed: 2,
    ahead: 1,
    behind: 0,
    isClean: false,
  });
  assert.equal(model.plan?.completedCount, 1);
  assert.equal(model.plan?.totalCount, 2);
  assert.equal(model.sessionPlans?.items[0]?.title, "本地计划");
  assert.equal(model.activitySummaryState, "running");
  assert.equal(model.hasContent, true);
});

test("已结束 Bash 以新输入收起边界过滤，不受头像重置边界影响", () => {
  const model = buildConversationStatusPanelModel({
    backgroundWorks: [
      bashWork({ workId: "bash-old", status: "resultPending", endedAt: 1_500 }),
      bashWork({ workId: "bash-new", status: "resultPending", endedAt: 2_500 }),
    ],
    activitySummaryDismissed: {
      at: 2_000,
      workIds: ["bash-old"],
      subagentIds: [],
      workflowRunIds: [],
    },
  });

  assert.deepEqual(
    model.endedBashWorks.map((work) => work.workId),
    ["bash-new"],
  );
});
