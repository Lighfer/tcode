import assert from "node:assert/strict";
import test from "node:test";
import {
  RewindScope,
  SessionEventType,
  type EventId,
  type SessionEvent,
  type SessionId,
  type TraceId,
  type TurnId,
} from "@tcode/contracts";
import {
  buildColdFileChangeSummaries,
  readConversationFileChangesFromEvents,
} from "./cold-file-change-summaries.js";
import { ProductProjection } from "./product-projection.js";

const SESSION_ID = "session-activity" as SessionId;
const TRACE_ID = "trace-activity" as TraceId;
const BASE_TIME = 1_700_000_000_000;

function createHarness() {
  const projection = new ProductProjection(SESSION_ID, "epoch-1");
  const events: SessionEvent[] = [];
  let sequence = 0;
  const send = (
    type: SessionEvent["type"],
    payload: unknown,
    options: { at?: number; turnId?: string } = {},
  ) => {
    sequence += 1;
    const event = {
      id: `event-${sequence}` as EventId,
      sessionId: SESSION_ID,
      turnId: (options.turnId ?? "turn-1") as TurnId,
      traceId: TRACE_ID,
      timestamp: new Date(options.at ?? BASE_TIME + sequence * 1000),
      sequenceNumber: sequence,
      type,
      payload,
    } as SessionEvent;
    events.push(event);
    const deltas = projection.applyEvent(event);
    return { event, deltas };
  };
  const hydrate = () => {
    const cold = new ProductProjection(SESSION_ID, "epoch-cold");
    cold.beginHydrationReplay();
    for (const event of events) cold.applyHydrationEvent(event);
    cold.completeHydrationReplay();
    return cold;
  };
  return { events, hydrate, projection, send };
}

test("活动汇总：新输入收起已结束项，空轮保留数字，失败/审批不误收起", () => {
  const { projection, send } = createHarness();
  send(SessionEventType.SessionCreated, { mode: "build", contextWindow: 200_000 });

  send(SessionEventType.BackgroundTaskStarted, {
    taskId: "bash-old",
    taskKind: "bash",
    command: "echo old",
    status: "running",
  });
  send(SessionEventType.BackgroundTaskCompleted, {
    taskId: "bash-old",
    taskKind: "bash",
    status: "completed",
  });
  send(SessionEventType.SubagentSpawned, {
    agentId: "agent-old",
    childSessionId: "child-old",
    agentType: "Explore",
    description: "Inspect",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-old",
    childSessionId: "child-old",
    status: "success",
    summaryText: "Done",
  });
  const progress = (runId: string, sequence: number, eventType: string, payload: unknown) =>
    send(SessionEventType.DynamicWorkflowRunProgress, {
      runId,
      toolCallId: runId,
      sequence,
      eventType,
      payload,
    });
  progress("workflow-old", 0, "run-started", {
    runId: "workflow-old",
    caps: { maxConcurrency: 1 },
  });
  progress("workflow-old", 1, "run-settled", { status: "completed" });

  assert.equal(projection.getSnapshot().completedActivityCount, 2);
  assert.equal(projection.getSnapshot().backgroundWorks[0]?.status, "resultPending");

  send(SessionEventType.TurnStarted, {
    turnNumber: 1,
    input: "next",
    messageId: "user-1",
  });
  const dismissed = projection.getSnapshot().activitySummaryDismissed;
  assert.ok(dismissed);
  assert.deepEqual(dismissed.workIds, ["bash-old"]);
  assert.deepEqual(dismissed.subagentIds, ["child-old"]);
  assert.deepEqual(dismissed.workflowRunIds, ["workflow-old"]);
  assert.equal(projection.getSnapshot().completedActivityCount, 2);

  const beforeError = projection.getSnapshot().activitySummaryDismissed;
  send(SessionEventType.TurnError, { error: { message: "send failed" } });
  assert.deepEqual(projection.getSnapshot().activitySummaryDismissed, beforeError);
  assert.equal(projection.getSnapshot().completedActivityCount, 2);

  send(SessionEventType.TurnStarted, {
    turnNumber: 2,
    input: "empty round",
    messageId: "user-2",
  });
  assert.equal(projection.getSnapshot().completedActivityCount, 2);
  assert.equal(projection.getSnapshot().subagents?.ended?.length, 1);

  // 空轮不推进头像边界；真正启动新后台任务后才切换计数批次。
  assert.equal(projection.getSnapshot().activityAvatarDismissed, undefined);
  send(SessionEventType.BackgroundTaskStarted, {
    taskId: "bash-new",
    taskKind: "bash",
    command: "echo new",
    status: "running",
  });
  assert.deepEqual(projection.getSnapshot().activityAvatarDismissed?.workIds, ["bash-old"]);
  assert.equal(projection.getSnapshot().completedActivityCount, 0);
  send(SessionEventType.BackgroundTaskCompleted, {
    taskId: "bash-new",
    taskKind: "bash",
    status: "failed",
    stderrTail: "boom",
  });
  assert.equal(
    projection.getSnapshot().backgroundWorks.find((work) => work.workId === "bash-new")
      ?.resultSummary,
    "boom",
  );
});

test("冷恢复种子归档已收起结果且不重新弹出，未知总数保持并在完整种子后恢复", () => {
  const { hydrate, projection, send } = createHarness();
  send(SessionEventType.SubagentSpawned, {
    agentId: "agent-old",
    childSessionId: "old",
    agentType: "Explore",
    description: "Old",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-old",
    childSessionId: "old",
    status: "success",
    summaryText: "Old result",
  });
  send(
    SessionEventType.TurnStarted,
    {
      turnNumber: 1,
      input: "dismiss",
      messageId: "user-1",
    },
    { at: BASE_TIME + 10_000 },
  );
  send(
    SessionEventType.TurnStarted,
    {
      turnNumber: 2,
      input: "dismiss again",
      messageId: "user-2",
    },
    { at: BASE_TIME + 20_000 },
  );
  send(
    SessionEventType.BackgroundTaskStarted,
    {
      taskId: "bash-new-batch",
      taskKind: "bash",
      command: "echo new batch",
      status: "running",
    },
    { at: BASE_TIME + 22_000 },
  );

  const cold = hydrate();
  cold.seedSubagents({
    revision: 1,
    childSessionIds: ["old", "fresh"],
    running: [],
    ended: [
      {
        childSessionId: "old",
        subagentType: "Explore",
        title: "Old",
        status: "success",
        endedAt: BASE_TIME + 1000,
      },
      {
        childSessionId: "fresh",
        subagentType: "Explore",
        title: "Fresh",
        status: "success",
        endedAt: BASE_TIME + 30_000,
      },
    ],
  });
  assert.equal(cold.getSnapshot().activitySummaryDismissed?.at, BASE_TIME + 20_000);
  assert.deepEqual(
    cold.getSnapshot().activitySummaryDismissed?.subagentIds.filter((id) => id === "old"),
    ["old"],
  );
  assert.equal(cold.getSnapshot().subagents?.ended?.length, 2);
  assert.equal(cold.getSnapshot().completedActivityCount, 1);
  assert.deepEqual(cold.getSnapshot().activityAvatarDismissed?.subagentIds, ["old"]);

  cold.seedWorkflowActivityHistory({
    runs: [
      { runId: "old-run", status: "completed", sequence: 2, settledAt: BASE_TIME + 15_000 },
      { runId: "fresh-run", status: "completed", sequence: 2, settledAt: BASE_TIME + 25_000 },
    ],
    childSessionIds: ["actor"],
  });
  assert.ok(cold.getSnapshot().activitySummaryDismissed?.workflowRunIds.includes("old-run"));
  assert.ok(!cold.getSnapshot().activitySummaryDismissed?.workflowRunIds.includes("fresh-run"));
  assert.equal(cold.getSnapshot().completedActivityCount, 2);

  cold.seedWorkflowActivityHistory(null);
  assert.equal(cold.getSnapshot().completedActivityCount, null);
  assert.equal(projection.getSnapshot().completedActivityCount, 0);
});

test("重试与取消去重，workflow actor 不重复计数，失败不计完成数", () => {
  const { projection, send } = createHarness();
  send(SessionEventType.SessionCreated, { mode: "build", contextWindow: 200_000 });
  const progress = (runId: string, sequence: number, eventType: string, payload: unknown) =>
    send(SessionEventType.DynamicWorkflowRunProgress, {
      runId,
      toolCallId: runId,
      sequence,
      eventType,
      payload,
    });
  progress("run-1", 0, "run-started", { runId: "run-1", caps: { maxConcurrency: 1 } });
  progress("run-1", 1, "run-settled", { status: "completed" });
  assert.equal(projection.getSnapshot().completedActivityCount, 1);
  // 重放旧水位 completed 不得重复计数。
  progress("run-1", 1, "run-settled", { status: "completed" });
  assert.equal(projection.getSnapshot().completedActivityCount, 1);
  progress("run-1", 2, "run-started", { runId: "run-1", caps: { maxConcurrency: 1 } });
  assert.equal(projection.getSnapshot().completedActivityCount, 0);
  progress("run-1", 3, "run-settled", { status: "errored" });
  assert.equal(projection.getSnapshot().completedActivityCount, 0);

  send(SessionEventType.SubagentSpawned, {
    agentId: "agent-1",
    childSessionId: "child-fail",
    agentType: "Explore",
    description: "Fail",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-1",
    childSessionId: "child-fail",
    status: "failed",
    summaryText: "Failed",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-1",
    childSessionId: "child-fail",
    status: "failed",
    summaryText: "Failed again",
  });
  assert.equal(projection.getSnapshot().completedActivityCount, 0);

  send(SessionEventType.SubagentSpawned, {
    agentId: "agent-cancel",
    childSessionId: "child-cancel",
    agentType: "Explore",
    description: "Cancel",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-cancel",
    childSessionId: "child-cancel",
    status: "cancelled",
    summaryText: "Cancelled",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-cancel",
    childSessionId: "child-cancel",
    status: "cancelled",
    summaryText: "Cancelled again",
  });
  assert.equal(projection.getSnapshot().completedActivityCount, 0);

  progress("run-stopped", 0, "run-started", { runId: "run-stopped", caps: { maxConcurrency: 1 } });
  progress("run-stopped", 1, "run-settled", { status: "stopped" });
  progress("run-stopped", 1, "run-settled", { status: "stopped" });
  assert.equal(projection.getSnapshot().completedActivityCount, 0);
  progress("run-stopped", 2, "run-started", { runId: "run-stopped", caps: { maxConcurrency: 1 } });
  progress("run-stopped", 3, "run-settled", { status: "completed" });
  assert.equal(projection.getSnapshot().completedActivityCount, 1);

  progress("run-actor", 0, "run-started", { runId: "run-actor", caps: { maxConcurrency: 1 } });
  send(SessionEventType.DynamicWorkflowRunProgress, {
    runId: "run-actor",
    toolCallId: "run-actor",
    sequence: 1,
    eventType: "actor-created",
    actorSessionId: "actor-child",
    payload: {
      actor: { siteId: "site", ordinal: 1 },
      name: "Worker",
      phaseName: "work",
    },
  });
  progress("run-actor", 2, "run-settled", { status: "completed" });
  const beforeActorDone = projection.getSnapshot().completedActivityCount;
  send(SessionEventType.SubagentSpawned, {
    agentId: "agent-child",
    childSessionId: "actor-child",
    agentType: "Explore",
    description: "Actor",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-child",
    childSessionId: "actor-child",
    status: "success",
    summaryText: "Actor done",
  });
  assert.equal(projection.getSnapshot().completedActivityCount, beforeActorDone);
});

test("有界预览外的成功活动仍进入总数，恢复旧 child 后按新批次只计一次", () => {
  const { projection, send } = createHarness();
  for (let index = 0; index < 105; index += 1) {
    send(SessionEventType.SubagentSpawned, {
      agentId: `agent-${index}`,
      childSessionId: `child-${index}`,
      agentType: "Explore",
      description: "Inspect",
    });
    send(SessionEventType.SubagentStopped, {
      agentId: `agent-${index}`,
      childSessionId: `child-${index}`,
      status: "success",
      summaryText: "Result",
    });
  }
  assert.equal(projection.getSnapshot().subagents?.ended?.length, 100);
  assert.equal(projection.getSnapshot().subagents?.endedTotal, 105);
  assert.equal(projection.getSnapshot().completedActivityCount, 105);
  send(SessionEventType.TurnStarted, { turnNumber: 1, input: "next", messageId: "next" });
  assert.equal(projection.getSnapshot().activitySummaryDismissed?.subagentIds.length, 105);
  assert.equal(projection.getSnapshot().completedActivityCount, 105);

  send(SessionEventType.SubagentSpawned, {
    agentId: "agent-0",
    childSessionId: "child-0",
    agentType: "Explore",
    description: "Resume",
  });
  send(SessionEventType.SubagentStopped, {
    agentId: "agent-0",
    childSessionId: "child-0",
    status: "success",
    summaryText: "Resumed",
  });
  assert.equal(projection.getSnapshot().completedActivityCount, 1);
  assert.equal(projection.getSnapshot().subagents?.ended?.length, 100);
  assert.equal(projection.getSnapshot().subagents?.ended?.[0]?.childSessionId, "child-0");
});

test("头像边界只认持久后台启动与成功恢复回执", () => {
  const { projection, send } = createHarness();
  projection.seedSubagents({
    revision: 1,
    childSessionIds: ["old"],
    running: [],
    ended: [
      {
        childSessionId: "old",
        subagentType: "Explore",
        title: "Old",
        status: "success",
        endedAt: 1,
      },
    ],
  });
  send(SessionEventType.TurnStarted, { turnNumber: 1, input: "resume", messageId: "u1" });
  assert.equal(projection.getSnapshot().completedActivityCount, 1);
  assert.equal(projection.getSnapshot().activityAvatarDismissed, undefined);

  send(SessionEventType.ToolCallScheduled, {
    toolCallId: "resume",
    toolName: "SendMessage",
    input: { to: "agent_new", message: "continue" },
    schedule: { parallelGroups: [["resume"]], executionOrder: ["resume"] },
  });
  send(SessionEventType.ToolCallStarted, { toolCallId: "resume", toolName: "SendMessage" });
  send(SessionEventType.ToolCallResult, {
    toolCallId: "resume",
    toolName: "SendMessage",
    result: { success: true, content: "Message message-id was queued for local agent agent_new." },
    duration: 1,
  });
  assert.equal(projection.getSnapshot().completedActivityCount, 1);
  assert.equal(projection.getSnapshot().activityAvatarDismissed, undefined);

  send(SessionEventType.ToolCallScheduled, {
    toolCallId: "resume-bg",
    toolName: "SendMessage",
    input: { to: "agent_new", message: "continue" },
    schedule: { parallelGroups: [["resume-bg"]], executionOrder: ["resume-bg"] },
  });
  send(SessionEventType.ToolCallStarted, { toolCallId: "resume-bg", toolName: "SendMessage" });
  send(SessionEventType.ToolCallResult, {
    toolCallId: "resume-bg",
    toolName: "SendMessage",
    result: {
      success: true,
      content:
        'Agent "agent_new" was stopped (completed); resumed it in the background with your message. Output: /tmp/out',
    },
    duration: 1,
  });
  assert.equal(projection.getSnapshot().completedActivityCount, 0);
  assert.deepEqual(projection.getSnapshot().activityAvatarDismissed?.subagentIds, ["old"]);

  const second = createHarness();
  second.projection.seedSubagents({
    revision: 1,
    childSessionIds: ["old"],
    running: [],
    ended: [
      {
        childSessionId: "old",
        subagentType: "Explore",
        title: "Old",
        status: "success",
        endedAt: 1,
      },
    ],
  });
  second.send(SessionEventType.TurnStarted, { turnNumber: 1, input: "bash", messageId: "u1" });
  second.send(SessionEventType.ToolCallScheduled, {
    toolCallId: "bash",
    toolName: "Bash",
    input: { command: "echo new", run_in_background: true },
    schedule: { parallelGroups: [["bash"]], executionOrder: ["bash"] },
  });
  assert.equal(second.projection.getSnapshot().activityAvatarDismissed, undefined);
  second.send(SessionEventType.ToolCallStarted, { toolCallId: "bash", toolName: "Bash" });
  assert.deepEqual(second.projection.getSnapshot().activityAvatarDismissed?.subagentIds, ["old"]);
});

test("latestFileChanges 保留最近轮次、版本单调、不连续/撤销与 rewind 回退", () => {
  const { hydrate, projection, send } = createHarness();
  send(SessionEventType.SessionCreated, { mode: "build", contextWindow: 200_000 });
  send(SessionEventType.TurnStarted, {
    turnNumber: 1,
    input: "edit",
    messageId: "user-1",
  });
  send(
    SessionEventType.TurnStarted,
    {
      turnNumber: 2,
      input: "explain",
      messageId: "user-2",
    },
    { turnId: "turn-2" },
  );
  const headers = () =>
    projection.getSnapshot().rows.window.filter((row) => row.kind === "turnHeader");
  const [header1, header2] = headers();
  assert.ok(header1 && header2);

  send(SessionEventType.CheckpointCreated, {
    checkpointId: "cp-1",
    messageId: "user-1",
    targetMessageId: "user-1",
    scope: RewindScope.Workspace,
    snapshotRef: "artifact://cp-1",
    fileChanges: { files: 1, additions: 2, deletions: 0, version: 1 },
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.rowId, header1.rowId);
  assert.deepEqual(projection.getSnapshot().latestFileChanges?.fileChanges, {
    files: 1,
    additions: 2,
    deletions: 0,
    version: 1,
    state: "active",
  });

  send(SessionEventType.TurnComplete, {
    response: "",
    tokenCount: 0,
    toolCallCount: 0,
    duration: 1,
    resultType: "success",
  });
  assert.notEqual(projection.getSnapshot().latestFileChanges?.state, "running");
  const settledState = projection.getSnapshot().latestFileChanges?.state;
  send(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "user-1",
    files: 2,
    additions: 3,
    deletions: 1,
    version: 2,
    discontinuous: true,
    items: [
      { path: "/work/a", additions: 1, deletions: 1, writeCount: 1, discontinuous: true },
      { path: "/work/b", additions: 2, deletions: 0, writeCount: 1 },
    ],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.version, 2);
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.discontinuous, true);
  assert.equal(projection.getSnapshot().latestFileChanges?.state, settledState);

  // 版本回退与未知消息不得覆盖已确认摘要。
  send(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "user-1",
    files: 1,
    additions: 9,
    deletions: 9,
    version: 1,
    items: [{ path: "/work/a", additions: 9, deletions: 9, writeCount: 1 }],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.version, 2);
  send(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "removed",
    files: 1,
    additions: 9,
    deletions: 9,
    version: 99,
    items: [{ path: "/work/x", additions: 9, deletions: 9, writeCount: 1 }],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.rowId, header1.rowId);

  // 新轮次只有拿到文件摘要才成为 latest；非连续摘要与旧轮迟到更新不回退。
  send(SessionEventType.CheckpointCreated, {
    checkpointId: "cp-2",
    messageId: "user-2",
    targetMessageId: "user-2",
    scope: RewindScope.Workspace,
    snapshotRef: "artifact://cp-2",
    fileChanges: { files: 1, additions: 1, deletions: 0, version: 1, discontinuous: true },
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.rowId, header2.rowId);
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.discontinuous, true);
  send(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "user-1",
    files: 3,
    additions: 4,
    deletions: 2,
    version: 3,
    items: [{ path: "/work/a", additions: 4, deletions: 2, writeCount: 2 }],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.rowId, header2.rowId);

  send(SessionEventType.RewindTriggered, {
    targetMessageId: "user-2",
    scope: RewindScope.Workspace,
    reason: "file_summary_rewind",
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.state, "reverted");
  send(SessionEventType.RewindTriggered, {
    targetMessageId: "user-2",
    scope: RewindScope.Conversation,
    branchGeneration: 1,
    branchCutAfterMessageId: "user-2",
    removedMessageIds: ["user-2"],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.rowId, header1.rowId);

  // 新轮没有文件摘要时保留上一份，不因新 turnHeader 出现而清空。
  send(
    SessionEventType.TurnStarted,
    { turnNumber: 3, input: "no changes", messageId: "user-3" },
    { turnId: "turn-3" },
  );
  assert.equal(projection.getSnapshot().latestFileChanges?.rowId, header1.rowId);

  const cold = hydrate();
  assert.deepEqual(
    cold.getSnapshot().latestFileChanges?.fileChanges,
    projection.getSnapshot().latestFileChanges?.fileChanges,
  );
  assert.equal(cold.getSnapshot().latestFileChanges?.rowId, header1.rowId);
});

test("ModelComplete 与失败轮文件结算保持终态和版本单调", () => {
  const { projection, send } = createHarness();
  send(SessionEventType.SessionCreated, { mode: "build", contextWindow: 200_000 });
  send(SessionEventType.TurnStarted, { turnNumber: 1, input: "edit", messageId: "user-1" });
  send(SessionEventType.CheckpointCreated, {
    checkpointId: "cp-1",
    messageId: "user-1",
    scope: RewindScope.Workspace,
    snapshotRef: "artifact://cp-1",
    fileChanges: { files: 1, additions: 1, deletions: 1, version: 1 },
  });
  send(SessionEventType.TurnError, { error: { message: "model failed", type: "model_error" } });
  const failedState = projection.getSnapshot().latestFileChanges?.state;
  assert.ok(failedState && failedState !== "running");
  send(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "user-1",
    files: 2,
    additions: 2,
    deletions: 2,
    version: 2,
    items: [
      { path: "/work/a", additions: 1, deletions: 1, writeCount: 1 },
      { path: "/work/b", additions: 1, deletions: 1, writeCount: 1 },
    ],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.state, failedState);
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.files, 2);

  send(SessionEventType.RewindTriggered, {
    targetMessageId: "user-1",
    scope: RewindScope.Workspace,
    reason: "file_summary_rewind",
  });
  send(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "user-1",
    files: 3,
    additions: 3,
    deletions: 3,
    version: 3,
    items: [{ path: "/work/a", additions: 3, deletions: 3, writeCount: 3 }],
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.state, "reverted");

  send(SessionEventType.TurnStarted, { turnNumber: 2, input: "next", messageId: "user-2" });
  send(SessionEventType.ModelComplete, {
    content: "done",
    stopReason: "stop",
    querySource: "main_turn",
    usage: { inputTokens: 1, outputTokens: 1 },
    contextWindow: 200_000,
    fileChanges: {
      files: 1,
      additions: 2,
      deletions: 1,
      version: 2,
      discontinuous: true,
      items: [{ path: "/work/b.ts", additions: 2, deletions: 1, writeCount: 1 }],
    },
  });
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.version, 2);
  assert.equal(projection.getSnapshot().latestFileChanges?.fileChanges?.discontinuous, true);
});

test("冷摘要 checkpointMissing 不伪造 patch 且保留缺口计数", async () => {
  const events: SessionEvent[] = [];
  let sequence = 0;
  const push = (type: SessionEvent["type"], payload: unknown, at = BASE_TIME + sequence * 1000) => {
    sequence += 1;
    events.push({
      id: `cold-${sequence}` as EventId,
      sessionId: SESSION_ID,
      turnId: "turn-1" as TurnId,
      traceId: TRACE_ID,
      timestamp: new Date(at),
      sequenceNumber: sequence,
      type,
      payload,
    } as SessionEvent);
  };
  push(SessionEventType.TurnStarted, { turnNumber: 1, input: "edit", messageId: "user-1" });
  push(SessionEventType.CheckpointCreated, {
    checkpointId: "cp-missing",
    messageId: "user-1",
    targetMessageId: "user-1",
    scope: RewindScope.Workspace,
    snapshotRef: "artifact://missing",
    fileChanges: {
      files: 2,
      additions: 2,
      deletions: 2,
      version: 2,
      items: [
        { path: "/work/a", additions: 1, deletions: 1, writeCount: 1, checkpointMissing: true },
      ],
    },
  });
  push(SessionEventType.WorkspaceFileChangeSummary, {
    messageId: "user-1",
    files: 2,
    additions: 3,
    deletions: 2,
    version: 3,
    items: [
      { path: "/work/a", additions: 2, deletions: 1, writeCount: 2, checkpointMissing: true },
    ],
  });
  const readArtifact = async (ref: string) => {
    if (ref !== "artifact://missing") throw new Error(`unexpected artifact ${ref}`);
    return JSON.stringify({
      version: 1,
      kind: "workspace_file_before_change",
      createdAt: "2026-11-19T00:00:00.000Z",
      toolCallId: "tool-b",
      toolName: "Write",
      files: [
        {
          path: "/work/b",
          beforeContent: "old\n",
          afterContent: "new\n",
          existedBefore: true,
          structuredPatch: [],
        },
      ],
    });
  };
  const summaries = await buildColdFileChangeSummaries({
    events,
    messageIds: ["user-1"],
    readArtifact,
  });
  const summary = summaries.get("user-1");
  assert.ok(summary);
  assert.equal(summary.files, 2);
  assert.equal(summary.version, 3);
  assert.equal(summary.items.filter((item) => item.checkpointMissing).length, 1);
  const detail = await readConversationFileChangesFromEvents({
    events,
    messageIds: ["user-1"],
    readArtifact,
  });
  assert.equal(detail.files, 2);
  assert.equal(detail.items.find((item) => item.path === "/work/a")?.patches.length, 0);
  assert.ok((detail.items.find((item) => item.path === "/work/b")?.patches.length ?? 0) > 0);
  assert.ok(detail.items.some((item) => item.path === "/work/a" && item.writeCount === 2));

  const failedReadSummaries = await buildColdFileChangeSummaries({
    events: events.slice(0, 2),
    messageIds: ["user-1"],
    readArtifact: async () => {
      throw new Error("artifact missing");
    },
  });
  assert.equal(failedReadSummaries.size, 0);
});
