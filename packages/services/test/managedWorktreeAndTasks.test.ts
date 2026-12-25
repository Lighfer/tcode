import assert from "node:assert/strict";
import test from "node:test";
import { parseWorktreeListPorcelain } from "../src/git/managed-worktree/index.js";
import type { GitWorktreeRepo } from "../src/git/managed-worktree/contract.js";
import {
  createManagedWorktreeServices,
  createWorktreeRemovalGate,
  WORKTREE_REMOVING_ERROR,
} from "../src/managed-worktree-tasks/index.js";
import type { ManagedWorktreeServicePorts } from "../src/managed-worktree-tasks/ports.js";
import type { CommandAck, CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";

const SAMPLE_ENVELOPE: CommandEnvelope = {
  commandId: "cmd-1",
  clientId: "client-1",
  sessionId: null,
  type: "createSession",
  payload: { firstInput: { text: "hello" } },
  issuedAt: 1_000,
};

test("parseWorktreeListPorcelain 正确解析正常、prunable 与 bare worktree 条目", () => {
  const porcelain = [
    "worktree /repo/main",
    "HEAD abc123",
    "branch refs/heads/main",
    "",
    "worktree /data/wt-1",
    "HEAD def456",
    "prunable gitdir file points to non-existent location",
    "",
  ].join("\0");
  const parsed = parseWorktreeListPorcelain(porcelain);
  assert.deepEqual(parsed, [
    { path: "/repo/main", head: "abc123", branchName: "main", prunable: false, bare: false },
    { path: "/data/wt-1", head: "def456", branchName: null, prunable: true, bare: false },
  ]);
});

test("WorktreeRemovalGate 在租约持有期间拒绝命中目录的会话操作", async () => {
  const gate = createWorktreeRemovalGate();
  assert.equal(gate.acquire("/wt/a"), true);
  assert.equal(gate.acquire("/wt/a"), false);
  await assert.rejects(
    gate.runSessionOperation(
      "s-1",
      async () => "/wt/a/sub",
      async () => "ok",
    ),
    (error: unknown) => error instanceof Error && error.message === WORKTREE_REMOVING_ERROR,
  );
  gate.release("/wt/a");
  const ok = await gate.runSessionOperation(
    "s-1",
    async () => "/wt/a/sub",
    async () => "ok",
  );
  assert.equal(ok, "ok");
});

test("createManagedWorktreeServices 删除按终端/脏工作区/CLI忙闲门禁依次拦截与放行", async () => {
  let hasTerminals = true;
  let dirty: boolean | null = true;
  let busySessions: string[] = ["s-busy"];
  let removedPath: string | null = null;

  const git: GitWorktreeRepo = {
    async scan() {
      return [];
    },
    async create() {
      throw new Error("not used");
    },
    async remove(req) {
      removedPath = req.path;
      return { ok: true };
    },
    async prune() {},
    async listStartRefs() {
      return null;
    },
    async isDirty() {
      return dirty;
    },
    async resolveManagedWorktree(target) {
      return { worktreeRoot: target, sourceRoot: "/repo" };
    },
    async resolveOrphanWorktree() {
      return null;
    },
  };

  const { inventory } = createManagedWorktreeServices({
    git,
    removalGate: createWorktreeRemovalGate(),
    async repository() {
      return {
        readTree: () => ({
          projects: [{ id: "p-1", deleted: false, roots: [{ rootPath: "/repo" }] }],
        }),
        listTasksByWorktree: () => [{ workspacePath: "/repo", workspaceIdentity: "local:/repo" }],
      } as unknown as Awaited<ReturnType<ManagedWorktreeServicePorts["repository"]>>;
    },
    runtime: {
      hasTerminalsUnder: async () => hasTerminals,
      releaseSessionsUnder: async (directory) => {
        assert.equal(directory, "/wt/item-1");
        return { released: [], busy: busySessions };
      },
      measureDirectory: async () => ({ bytes: 0, lastModifiedAt: null }),
    },
    agent: {
      supportsWorktreeCwd: async () => true,
      sendCommand: async () =>
        ({ status: "accepted", commandId: "cmd-1", sessionId: "s-new" }) as never,
      queryCommandResult: async () => "unknown",
    },
  });

  const blockedTerminal = await inventory.removeWorktree({ path: "/wt/item-1" });
  assert.deepEqual(blockedTerminal, {
    ok: false,
    error: { code: "worktree-in-use", detail: "terminal" },
  });

  hasTerminals = false;
  const blockedDirty = await inventory.removeWorktree({ path: "/wt/item-1" });
  assert.deepEqual(blockedDirty, { ok: false, error: { code: "worktree-dirty" } });

  dirty = false;
  const blockedBusy = await inventory.removeWorktree({ path: "/wt/item-1" });
  assert.deepEqual(blockedBusy, {
    ok: false,
    error: { code: "worktree-in-use", detail: "running" },
  });

  busySessions = [];
  const removed = await inventory.removeWorktree({ path: "/wt/item-1" });
  assert.deepEqual(removed, { ok: true });
  for (let attempt = 0; attempt < 20 && removedPath === null; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(removedPath, "/wt/item-1");
});

test("startNewTask / retryCreation / continueWithoutWorktree 每次重试换发 sessionId 与 commandId，fork 保留 childSessionId", async () => {
  const reservedTasks: string[] = [];
  const sentEnvelopes: CommandEnvelope[] = [];
  let rejectNextSend = true;

  const git: GitWorktreeRepo = {
    async scan() {
      return [];
    },
    async create() {
      return {
        ok: true,
        cwd: "/wt/wt-new",
        worktree: {
          path: "/wt/wt-new",
          sourceRoot: "/repo",
          head: "deadbeef",
          branchName: "tcode/wt-new",
        },
      };
    },
    async remove() {
      return { ok: true };
    },
    async prune() {},
    async listStartRefs() {
      return null;
    },
    async isDirty() {
      return false;
    },
    async resolveManagedWorktree(target) {
      return { worktreeRoot: target, sourceRoot: "/repo" };
    },
    async resolveOrphanWorktree() {
      return null;
    },
  };

  const { worktrees: service } = createManagedWorktreeServices({
    git,
    removalGate: createWorktreeRemovalGate(),
    async repository() {
      return {
        readTree: () => ({
          projects: [
            { id: "p-1", deleted: false, roots: [{ rootPath: "/repo", isPrimary: true }] },
          ],
        }),
        reserveCreatedTask: (input: { task: { taskId?: string } }) => {
          if (input.task.taskId) reservedTasks.push(input.task.taskId);
          return {
            workspacePath: "/repo",
            taskId: input.task.taskId ?? "",
            projectId: "p-1",
            cwd: "/wt/wt-new",
            worktreeRoot: "/wt/wt-new",
            additionalDirectories: [],
          };
        },
        releaseReservedTask: () => "released" as const,
        resolveSessionDirectories: () => ({
          workspacePath: "/repo",
          projectId: "p-1",
          cwd: "/repo",
          worktreeRoot: null,
          additionalDirectories: [],
        }),
      } as unknown as Awaited<ReturnType<ManagedWorktreeServicePorts["repository"]>>;
    },
    runtime: {
      hasTerminalsUnder: async () => false,
      releaseSessionsUnder: async () => ({ released: [], busy: [] }),
      measureDirectory: async () => ({ bytes: 0, lastModifiedAt: null }),
    },
    agent: {
      supportsWorktreeCwd: async () => true,
      sendCommand: async ({ envelope }) => {
        sentEnvelopes.push(envelope);
        if (rejectNextSend) {
          return {
            status: "rejected",
            commandId: envelope.commandId,
            reasonCode: "fault.command.executionFailed",
          } as CommandAck;
        }
        const payload = envelope.payload as {
          sessionId?: string;
          targetCwd?: { childSessionId?: string };
        };
        const sessionId =
          envelope.type === "createSession"
            ? payload.sessionId!
            : payload.targetCwd!.childSessionId!;
        return {
          status: "accepted",
          commandId: envelope.commandId,
          result: { type: envelope.type, sessionId },
        } as CommandAck;
      },
      queryCommandResult: async () => "unknown",
    },
  });

  const started = await service.startNewTask({
    workspacePath: "/repo",
    projectId: "p-1",
    ref: null,
    envelope: SAMPLE_ENVELOPE,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  // 等待异步创建与首次失败完成。
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(sentEnvelopes.length, 1);
  const firstPayload = sentEnvelopes[0]!.payload as { sessionId?: string };
  assert.match(firstPayload.sessionId ?? "", /^sess_/u);
  assert.equal(reservedTasks[0], firstPayload.sessionId);

  // 失败后重试：必须换发新 commandId 与 sessionId（且先由 reserveCreatedTask 使用）。
  await service.retryCreation({ creationId: started.creationId });
  assert.equal(sentEnvelopes.length, 2);
  const retryEnv = sentEnvelopes[1]!;
  assert.notEqual(retryEnv.commandId, SAMPLE_ENVELOPE.commandId);
  const retryPayload = retryEnv.payload as { sessionId?: string };
  assert.match(retryPayload.sessionId ?? "", /^sess_/u);
  assert.notEqual(retryPayload.sessionId, firstPayload.sessionId);
  assert.equal(reservedTasks[1], retryPayload.sessionId);

  // 失败后取消 worktree 在主目录继续：同样换发新 commandId 与 sessionId。
  rejectNextSend = false;
  await service.continueWithoutWorktree({ creationId: started.creationId });
  assert.equal(sentEnvelopes.length, 3);
  const localEnv = sentEnvelopes[2]!;
  assert.notEqual(localEnv.commandId, retryEnv.commandId);
  const localPayload = localEnv.payload as { sessionId?: string };
  assert.match(localPayload.sessionId ?? "", /^sess_/u);
  assert.notEqual(localPayload.sessionId, retryPayload.sessionId);

  // forkToWorktree：走 forkStableConversation，保留 sess_ childSessionId。
  const forkStarted = await service.forkToWorktree({
    workspacePath: "/repo",
    envelope: {
      commandId: "cmd-fork-1",
      clientId: "client-1",
      sessionId: "parent-1",
      type: "forkAssistant",
      payload: { messageId: "msg-1" },
      issuedAt: 2_000,
    },
  });
  assert.equal(forkStarted.ok, true);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(sentEnvelopes.length, 4);
  const forkPayload = sentEnvelopes[3]!.payload as {
    targetCwd?: { childSessionId?: string };
  };
  assert.match(forkPayload.targetCwd?.childSessionId ?? "", /^sess_/u);
});
