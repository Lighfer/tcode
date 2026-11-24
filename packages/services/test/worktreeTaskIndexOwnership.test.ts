import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildRemoteWorkspaceIdentity,
  TCODE_PROTOCOL_NAME,
  TCODE_PROTOCOL_VERSION,
  tcodeSessionStateSnapshotSchema,
  type TCodeSessionInfo,
  type TCodeSessionStateSnapshot,
  type TCodeWorkspaceEvent,
} from "@tcode/shared";
import type { ITCodeAgentService } from "../src/tcode-agent/tcodeAgent.js";
import { repairSubagentTaskIndex } from "../src/tcode-agent/repairSubagentTaskIndex.js";
import { resolveSessionDirectoryTarget } from "../src/tcode-agent/sessionDirectoryLineage.js";
import { resolveSessionOwnershipWorkspace } from "../src/tcode-agent/sessionOwnershipWorkspace.js";
import { createTCodeTaskIndexSyncer } from "../src/tcode-agent/tcodeTaskIndexSyncer.js";
import { createTCodeTaskServiceAdapter } from "../src/tcode-agent/tcodeTaskServiceAdapter.js";
import { createTCodeSessionApiRetryRuntimeTracker } from "../src/tcode-session/tcodeSessionApiRetry.js";
import { createTCodeDeferredDraftRegistry } from "../src/tcode-session/tcodeSessionDraftRegistry.js";
import { createTCodeSessionService } from "../src/tcode-session/tcodeSessionService.js";
import { createProjectStack, openDirectory } from "./fixtures/projectStack.js";

function buildWorktreeSnapshot(params: {
  sessionId: string;
  projectRoot: string;
  worktreeCwd: string;
  title?: string;
  status?: TCodeSessionStateSnapshot["session"]["status"];
  updatedAt?: number;
  withUserMessage?: boolean;
}): TCodeSessionStateSnapshot {
  return tcodeSessionStateSnapshotSchema.parse({
    protocol: { name: TCODE_PROTOCOL_NAME, version: TCODE_PROTOCOL_VERSION },
    session: {
      sessionId: params.sessionId,
      workspace: {
        workspacePath: params.worktreeCwd,
        workspaceKey: params.projectRoot,
      },
      sessionKind: "interactive",
      title: params.title ?? "Worktree task title",
      mode: "build",
      status: params.status ?? "idle",
      createdAt: 100,
      updatedAt: params.updatedAt ?? 200,
    },
    settings: {
      model: { available: [] },
      thoughtLevel: { enabled: false, available: [] },
      mode: { current: "build" },
    },
    projection: {
      sessionId: params.sessionId,
      status: params.status ?? "idle",
      mode: "build",
      turnCount: 0,
      totalTokenCount: 0,
      contextUsed: 0,
      contextWindow: 200_000,
      pendingPermissions: [],
      activeToolCalls: [],
      backgroundJobs: [],
    },
    runtime: { eventSeq: 2, stateRevision: 1, pendingRequestIds: [] },
    messages: params.withUserMessage
      ? [
          {
            info: {
              messageId: "msg-1",
              sessionId: params.sessionId,
              role: "user",
              time: { created: 150 },
              agent: "build",
            },
            parts: [
              {
                type: "text",
                partId: "part-1",
                sessionId: params.sessionId,
                messageId: "msg-1",
                text: "你好，测试 worktree 任务",
              },
            ],
          },
        ]
      : [],
    slashCommands: [{ name: "compact", description: "Compact" }],
  });
}

test("resolveSessionOwnershipWorkspace 正确区分本地 worktree、已收敛本地及远端引用", () => {
  const remoteIdentity = buildRemoteWorkspaceIdentity("/repo/project", {
    kind: "ssh",
    host: "dev",
    port: 22,
    username: "alice",
  });

  assert.deepEqual(
    resolveSessionOwnershipWorkspace({
      workspaceKey: "/repo/project",
      workspacePath: "/worktrees/e0ae/project",
    }),
    {
      workspacePath: "/repo/project",
      cwd: "/worktrees/e0ae/project",
    },
  );

  assert.deepEqual(
    resolveSessionOwnershipWorkspace({
      workspaceKey: "/repo/project",
      workspacePath: "/repo/project",
    }),
    {
      workspacePath: "/repo/project",
    },
  );

  assert.deepEqual(
    resolveSessionOwnershipWorkspace({
      workspaceKey: remoteIdentity,
      workspacePath: "/repo/project",
      workspaceIdentity: remoteIdentity,
    }),
    {
      workspacePath: "/repo/project",
      workspaceIdentity: remoteIdentity,
    },
  );

  assert.deepEqual(
    resolveSessionOwnershipWorkspace({
      workspaceKey: remoteIdentity,
      workspacePath: "/repo/project",
    }),
    {
      workspacePath: "/repo/project",
      workspaceIdentity: remoteIdentity,
    },
  );
});

test("worktree snapshot 同步与 adapter 读取始终将 tasks 行归属到 projectRoot 并保留 worktree_root/root_path", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-wt-ownership-"));
  const projectRoot = join(dir, "test-repo");
  const worktreeRoot = join(dir, "worktrees", "e0ae");
  const worktreeCwd = join(worktreeRoot, "test-repo");
  await mkdir(projectRoot, { recursive: true });
  await mkdir(worktreeCwd, { recursive: true });

  const stack = createProjectStack(dir);
  let snapshot = buildWorktreeSnapshot({
    sessionId: "sess-wt-1",
    projectRoot,
    worktreeCwd,
    title: "Worktree Initial Title",
    withUserMessage: true,
  });

  const disposable = { dispose() {} };
  const agentServiceMock = {
    async createSession() {
      return snapshot;
    },
    async readSession() {
      return snapshot;
    },
    async resumeSession() {
      return snapshot;
    },
    onStateUpdated() {
      return disposable;
    },
    onSessionEvent() {
      return disposable;
    },
    onRuntimeLifecycle() {
      return disposable;
    },
    onAgentRuntimeLifecycle() {
      return disposable;
    },
    onRuntimeRestarted() {
      return disposable;
    },
    onAgentRuntimeRestarted() {
      return disposable;
    },
    onDynamicSessionsIndexFrame() {
      return () => disposable;
    },
    onDynamicWorkspaceConfigFrame() {
      return () => disposable;
    },
    disposeAll() {},
  } as unknown as ITCodeAgentService;

  const syncer = createTCodeTaskIndexSyncer({
    agentService: agentServiceMock,
    taskIndexRepo: stack.taskIndex,
  });

  const observedSubscriptions: Array<{ workspacePath: string; sessionId: string }> = [];
  const wrappedSyncer: typeof syncer = {
    ...syncer,
    ensureSessionSubscription(target, options) {
      observedSubscriptions.push({
        workspacePath: target.workspacePath,
        sessionId: target.sessionId,
      });
      syncer.ensureSessionSubscription(target, options);
    },
  };

  const sessionService = createTCodeSessionService({
    agentService: agentServiceMock,
    taskIndexSyncer: wrappedSyncer,
  });

  const adapter = createTCodeTaskServiceAdapter({
    tcodeAgentService: agentServiceMock,
    taskIndexRepo: stack.taskIndex,
    taskIndexSyncer: syncer,
  });

  const workspaceEvents: TCodeWorkspaceEvent[] = [];
  const sub = syncer.onDynamicWorkspaceEvent({ workspacePath: projectRoot })((event) => {
    workspaceEvents.push(event);
  });

  try {
    const project = await openDirectory(stack, projectRoot);
    const repo = await stack.storage.repository();
    repo.reserveCreatedTask({
      task: { workspacePath: projectRoot, taskId: "sess-wt-1" },
      projectId: project.id,
      cwd: worktreeCwd,
      worktreeRoot,
    });

    await sessionService.createSession({
      workspacePath: projectRoot,
      sessionId: "sess-wt-1",
      persistence: "immediate",
    });

    assert.deepEqual(observedSubscriptions, [
      { workspacePath: projectRoot, sessionId: "sess-wt-1" },
    ]);
    assert.equal(workspaceEvents.length, 1);

    const firstMeta = await syncer.syncSnapshotAndBroadcast(snapshot, {
      broadcastReason: "task_status_changed",
      moveGroupedTaskToTop: true,
    });
    assert.equal(firstMeta.workspacePath, projectRoot);
    assert.equal(firstMeta.cwd, worktreeCwd);
    assert.equal(firstMeta.worktreeRoot, worktreeRoot);

    snapshot = buildWorktreeSnapshot({
      sessionId: "sess-wt-1",
      projectRoot,
      worktreeCwd,
      title: "Worktree Updated Title",
      updatedAt: 300,
      withUserMessage: true,
    });

    const adapterSnapshot = await adapter.getTaskSnapshot({
      workspacePath: projectRoot,
      taskId: "sess-wt-1",
      clientMode: "desktop-continuous",
    });
    assert.ok(adapterSnapshot);
    assert.equal(adapterSnapshot.meta.workspacePath, projectRoot);
    assert.equal(adapterSnapshot.meta.cwd, worktreeCwd);
    assert.equal(adapterSnapshot.meta.worktreeRoot, worktreeRoot);

    const db = stack.taskIndex.getProjectStorageConnection();
    const rows = db
      .prepare(
        "SELECT workspace_key, workspace_path, root_path, worktree_root, project_id, title FROM tasks",
      )
      .all() as Array<Record<string, unknown>>;

    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.workspace_key, projectRoot);
    assert.equal(rows[0]?.workspace_path, projectRoot);
    assert.equal(rows[0]?.root_path, worktreeCwd);
    assert.equal(rows[0]?.worktree_root, worktreeRoot);
    assert.equal(rows[0]?.project_id, project.id);
    assert.equal(rows[0]?.title, "Worktree Updated Title");
    assert.equal(workspaceEvents.length, 2);
    for (const event of workspaceEvents) {
      assert.equal(event.type, "workspace_task_list_changed");
      if (event.type === "workspace_task_list_changed") {
        assert.equal(event.workspacePath, projectRoot);
        assert.equal(event.taskMeta?.workspacePath, projectRoot);
        assert.equal(event.taskMeta?.cwd, worktreeCwd);
        assert.equal(event.taskMeta?.worktreeRoot, worktreeRoot);
      }
    }
  } finally {
    sub.dispose();
    adapter.disposeAll();
    syncer.disposeAll();
    stack.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("worktree snapshot 的 draft、apiRetry、directory lineage 与 subagent 清理均按归属工作区对齐", async () => {
  const projectRoot = "/repo/project";
  const worktreeCwd = "/worktrees/e0ae/project";
  const snapshot = buildWorktreeSnapshot({
    sessionId: "sess-wt-2",
    projectRoot,
    worktreeCwd,
    status: "running",
  });

  const drafts = createTCodeDeferredDraftRegistry();
  drafts.remember({ workspacePath: projectRoot }, snapshot);
  assert.equal(drafts.has({ workspacePath: projectRoot, sessionId: "sess-wt-2" }), true);
  assert.equal(drafts.has({ workspacePath: worktreeCwd, sessionId: "sess-wt-2" }), false);

  const retryTracker = createTCodeSessionApiRetryRuntimeTracker();
  retryTracker.trackApiRetryFromSessionEvent(
    { workspacePath: projectRoot, sessionId: "sess-wt-2" },
    {
      type: "session.event",
      event: {
        type: "session.updated",
        sessionId: "sess-wt-2",
        payload: {
          apiRetry: {
            attempt: 2,
            maxRetries: 5,
            nextRetryAt: 99_999,
            message: "retrying",
          },
        },
      },
    } as never,
  );
  const patchedSnapshot = retryTracker.withApiRetryRuntime(snapshot);
  assert.equal(patchedSnapshot.runtime.apiRetry?.attempt, 2);

  const resolved = await resolveSessionDirectoryTarget(
    { workspacePath: projectRoot, sessionId: "sess-wt-2" },
    async (sessionId) => ({
      sessionId,
      sessionKind: "interactive",
      workspace: { workspacePath: worktreeCwd, workspaceKey: projectRoot },
    }),
  );
  assert.deepEqual(resolved, { workspacePath: projectRoot, sessionId: "sess-wt-2" });

  await assert.rejects(
    resolveSessionDirectoryTarget(
      { workspacePath: projectRoot, sessionId: "sess-wt-2" },
      async (sessionId) => ({
        sessionId,
        sessionKind: "interactive",
        workspace: { workspacePath: "/other/wt", workspaceKey: "/other/project" },
      }),
    ),
    /project\.session-lineage-invalid/u,
  );

  const softDeleted: Array<{ workspacePath: string; taskId: string }> = [];
  await repairSubagentTaskIndex({
    target: { workspacePath: projectRoot },
    visibleSessionIds: new Set(),
    agentService: {
      async listSessions(): Promise<TCodeSessionInfo[]> {
        return [
          {
            sessionId: "sub-wt-1",
            sessionKind: "subagent_child",
            workspace: { workspacePath: worktreeCwd, workspaceKey: projectRoot },
            title: "subagent",
            mode: "build",
            status: "idle",
            createdAt: 1,
            updatedAt: 2,
          },
          {
            sessionId: "sub-other-1",
            sessionKind: "subagent_child",
            workspace: { workspacePath: "/other/wt", workspaceKey: "/other/project" },
            title: "other",
            mode: "build",
            status: "idle",
            createdAt: 1,
            updatedAt: 2,
          },
        ];
      },
    },
    taskIndexRepo: {
      async listTaskMetas() {
        return [
          {
            taskId: "sub-wt-1",
            traceId: "tr-1" as never,
            title: "subagent",
            workspacePath: projectRoot,
            createdAt: 1,
            updatedAt: 2,
            mode: "build",
          },
          {
            taskId: "sub-other-1",
            traceId: "tr-2" as never,
            title: "other",
            workspacePath: projectRoot,
            createdAt: 1,
            updatedAt: 2,
            mode: "build",
          },
        ];
      },
      async updateTaskState(params) {
        softDeleted.push({ workspacePath: params.workspacePath, taskId: params.taskId });
        return null;
      },
    },
    isCurrent: () => true,
    onRemoved() {},
  });
  assert.deepEqual(softDeleted, [{ workspacePath: projectRoot, taskId: "sub-wt-1" }]);
});
