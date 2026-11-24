import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRemoteWorkspaceIdentity,
  TCODE_PROTOCOL_NAME,
  TCODE_PROTOCOL_VERSION,
  tcodeSessionStateSnapshotSchema,
  type TCodeSessionStateSnapshot,
} from "@tcode/shared";
import type { QueueItem } from "@tcode/shared/tcode-protocol-v4";
import { tcodeSessionSnapshotToTaskMeta } from "../src/lib/tcodeSessionProjection.js";
import { planQueueConfigApply } from "../src/composer-edit-mode/queueConfigApply.js";
import {
  appendConversationSelectionReference,
  createConversationSelectionReference,
  getConversationSelectionReferenceScope,
  parsePromptConversationSelections,
  retainSelectionCommentsWithLiveSource,
  setConversationSelectionReferenceScope,
} from "../src/lib/conversationSelectionReference.js";
import { buildComposerScopeKey } from "../src/lib/composerScope.js";
import { formatManagedWorktreeError } from "../src/managed-worktrees/managedWorktreeErrors.js";
import { formatWorktreeLabel } from "../src/managed-worktrees/worktreeLabel.js";
import { readComposerPromptContexts } from "../src/store/composerPromptContextStore.js";
import { seedPptxElementReferencesForScope } from "../src/v4/composer/usePptxElementReferences.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

function createTestIntl(messages: Record<string, string>) {
  return {
    formatMessage: (descriptor: { id: string }, values?: Record<string, string | number>) =>
      (messages[descriptor.id] ?? descriptor.id).replace(/\{(\w+)\}/g, (_all, key: string) =>
        String(values?.[key] ?? `{${key}}`),
      ),
  } as unknown as Parameters<typeof formatWorktreeLabel>[0];
}

function makeQueueItem(overrides: Partial<QueueItem> & { queueItemId: string }): QueueItem {
  return {
    kind: "prompt",
    text: "hello",
    mode: "build",
    dispatch: { state: "queued", enqueuedAt: 1 },
    ...overrides,
  };
}

test("Worktree 标签格式化与受管错误本地化同时支持 POSIX 与 Windows 路径", () => {
  const intl = createTestIntl(zhCN);

  assert.equal(formatWorktreeLabel(intl, undefined), null);
  assert.equal(formatWorktreeLabel(intl, "single"), null);
  assert.equal(
    formatWorktreeLabel(intl, "/home/dev/.tcode/worktrees/w-01/my-repo/"),
    "my-repo · w-01",
  );
  assert.equal(
    formatWorktreeLabel(intl, "C:\\Users\\dev\\.tcode\\worktrees\\w-02\\tcode"),
    "tcode · w-02",
  );

  assert.equal(
    formatManagedWorktreeError(intl, new Error("project.worktree-worktree-dirty")),
    zhCN["git.managedWorktree.error.worktree-dirty"],
  );
  assert.equal(
    formatManagedWorktreeError(intl, "worktree.not-repository"),
    zhCN["git.managedWorktree.error.not-repository"],
  );
  assert.equal(
    formatManagedWorktreeError(intl, new Error("unexpected-raw-error")),
    zhCN["git.managedWorktree.error.generic"],
  );
});

test("Composer 编辑态把新模型/权限模式应用到其他排队项时排除自身、已锁定与 compact 项", () => {
  const newModel = { providerId: "glm", modelId: "glm-5" };
  const oldModel = { providerId: "glm", modelId: "glm-4" };
  const items: QueueItem[] = [
    makeQueueItem({ queueItemId: "self", modelSelection: oldModel, mode: "build" }),
    makeQueueItem({ queueItemId: "locked", modelSelection: oldModel, editLock: true }),
    makeQueueItem({ queueItemId: "compact-item", kind: "compact", modelSelection: oldModel }),
    makeQueueItem({
      queueItemId: "dispatched",
      modelSelection: oldModel,
      dispatch: { state: "dispatched", enqueuedAt: 1, dispatchedAt: 2 },
    }),
    makeQueueItem({ queueItemId: "same", modelSelection: newModel, mode: "yolo" }),
    makeQueueItem({ queueItemId: "target-model", modelSelection: oldModel, mode: "yolo" }),
    makeQueueItem({ queueItemId: "target-mode", modelSelection: newModel, mode: "build" }),
  ];

  const plan = planQueueConfigApply(items, { modelSelection: newModel, mode: "yolo" }, "self");
  assert.deepEqual(plan, {
    queueItemIds: ["target-model", "target-mode"],
    modelSelection: newModel,
    mode: "yolo",
  });

  assert.equal(
    planQueueConfigApply(
      [makeQueueItem({ queueItemId: "only-same", modelSelection: newModel, mode: "yolo" })],
      { modelSelection: newModel, mode: "yolo" },
    ),
    null,
  );
});

test("seedPptxElementReferencesForScope 接受 remoteSessionId 并按作用域写入提示词上下文", () => {
  const ref = {
    id: "pptx-ref-1",
    workspacePath: "/remote/repo",
    workspaceIdentity: "ssh://dev/remote/repo",
    path: "slides/deck.pptx",
    slideNumber: 1,
    shapeId: "shape-1",
    shapeName: "Title",
    kind: "text" as const,
    text: "Agenda",
    fileFingerprint: "fp-1",
    capturedAt: 100,
  };
  seedPptxElementReferencesForScope(
    {
      workspacePath: "/remote/repo",
      workspaceIdentity: "ssh://dev/remote/repo",
      remoteSessionId: "remote-session-1",
    },
    "__edit__:row-9",
    [ref],
  );
  const scopeKey = buildComposerScopeKey("/remote/repo", "ssh://dev/remote/repo", "__edit__:row-9");
  assert.deepEqual(readComposerPromptContexts("pptx", scopeKey), [ref]);
});

test("对话选区批注支持去重覆盖评论、解析 userselect 区块并在 rewind 删除来源行后收敛", () => {
  const initial = createConversationSelectionReference({
    contentType: "assistant",
    sourceSessionId: "session-1",
    sourceRowId: 10,
    text: "需要保留的回答片段",
    comment: "第一版批注",
  });
  const first = appendConversationSelectionReference([], initial);
  assert.equal(first.ok, true);
  assert.equal(first.references.length, 1);

  const updated = appendConversationSelectionReference(
    first.references,
    createConversationSelectionReference({
      contentType: "assistant",
      sourceSessionId: "session-1",
      sourceRowId: 10,
      text: "需要保留的回答片段",
      comment: "修订后的批注",
    }),
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.duplicate, true);
  assert.equal(updated.references[0]?.comment, "修订后的批注");

  const parsed = parsePromptConversationSelections(
    '请按批注修改\n\n# userselect:\n```userselect\n[{"text":"需要保留的回答片段","comment":"修订后的批注","agent":"assistant"}]\n```',
  );
  assert.equal(parsed.visibleContent, "请按批注修改");
  assert.equal(parsed.references[0]?.comment, "修订后的批注");

  setConversationSelectionReferenceScope("session-1", "/repo", updated.references);
  const loaded = getConversationSelectionReferenceScope("session-1", "/repo");
  assert.equal(loaded.length, 1);

  const retainedWhenMissing = retainSelectionCommentsWithLiveSource(loaded, "session-1", {
    firstRowId: 1,
    window: [{ rowId: 9 }, { rowId: 11 }],
  });
  assert.equal(retainedWhenMissing.length, 0);
});

function createProjectionSnapshot(
  workspace: TCodeSessionStateSnapshot["session"]["workspace"],
): TCodeSessionStateSnapshot {
  return tcodeSessionStateSnapshotSchema.parse({
    protocol: { name: TCODE_PROTOCOL_NAME, version: TCODE_PROTOCOL_VERSION },
    session: {
      sessionId: "session_wt_1",
      workspace,
      sessionKind: "interactive",
      title: "Worktree 归属投影",
      mode: "build",
      status: "idle",
      createdAt: 100,
      updatedAt: 200,
    },
    settings: {
      model: { available: [] },
      thoughtLevel: { enabled: false, available: [] },
      mode: { current: "build" },
    },
    projection: {
      sessionId: "session_wt_1",
      status: "idle",
      mode: "build",
      turnCount: 0,
      totalTokenCount: 0,
      contextUsed: 0,
      contextWindow: 200_000,
      pendingPermissions: [],
      activeToolCalls: [],
      backgroundJobs: [],
    },
    runtime: { eventSeq: 1, stateRevision: 1, pendingRequestIds: [] },
    messages: [],
  });
}

test("tcodeSessionSnapshotToTaskMeta 对受管 worktree 收敛项目归属、保留 cwd 并隔离远端 identity", () => {
  const projectRoot = "C:\\repo\\test-repo";
  const worktreeCwd = "C:\\Users\\dev\\.tcode\\worktrees\\e0ae\\test-repo";

  const unconvergedWorktreeMeta = tcodeSessionSnapshotToTaskMeta(
    createProjectionSnapshot({
      workspacePath: worktreeCwd,
      workspaceKey: projectRoot,
    }),
  );
  assert.equal(unconvergedWorktreeMeta.workspacePath, projectRoot);
  assert.equal(unconvergedWorktreeMeta.workspaceIdentity, undefined);
  assert.equal(unconvergedWorktreeMeta.cwd, worktreeCwd);

  const convergedLocalMeta = tcodeSessionSnapshotToTaskMeta(
    createProjectionSnapshot({
      workspacePath: projectRoot,
      workspaceKey: projectRoot,
    }),
  );
  assert.equal(convergedLocalMeta.workspacePath, projectRoot);
  assert.equal(convergedLocalMeta.workspaceIdentity, undefined);
  assert.equal(convergedLocalMeta.cwd, undefined);

  const remoteIdentity = buildRemoteWorkspaceIdentity("/srv/app", {
    kind: "ssh",
    host: "dev-host",
    port: 22,
    username: "dev",
  });
  const remoteViaKeyMeta = tcodeSessionSnapshotToTaskMeta(
    createProjectionSnapshot({
      workspacePath: "/srv/app",
      workspaceKey: remoteIdentity,
    }),
  );
  assert.equal(remoteViaKeyMeta.workspacePath, "/srv/app");
  assert.equal(remoteViaKeyMeta.workspaceIdentity, remoteIdentity);
  assert.equal(remoteViaKeyMeta.cwd, undefined);

  const remoteExplicitMeta = tcodeSessionSnapshotToTaskMeta(
    createProjectionSnapshot({
      workspacePath: "/srv/app",
      workspaceIdentity: remoteIdentity,
      workspaceKey: remoteIdentity,
    }),
  );
  assert.equal(remoteExplicitMeta.workspacePath, "/srv/app");
  assert.equal(remoteExplicitMeta.workspaceIdentity, remoteIdentity);
  assert.equal(remoteExplicitMeta.cwd, undefined);
});
