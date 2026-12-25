import assert from "node:assert/strict";
import test from "node:test";
import { createTCodeTaskServiceAdapter } from "../src/tcode-agent/tcodeTaskServiceAdapter.js";
import type { ITCodeAgentService } from "../src/tcode-agent/tcodeAgent.js";

interface PreviewFixture {
  sessionId: string;
  revision?: string;
  blockedReason?: string;
  completed?: boolean;
  incomplete?: boolean;
}

function task(taskId: string, workspacePath: string, workspaceIdentity?: string) {
  return {
    taskId,
    workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
  } as never;
}

function preview(fixture: PreviewFixture) {
  return {
    sessionId: fixture.sessionId,
    revision: fixture.revision ?? `rev-${fixture.sessionId}`,
    sessionIds: [fixture.sessionId],
    forks: [],
    retainedArtifacts: [],
    deletedFiles: 0,
    ...(fixture.blockedReason ? { blockedReason: fixture.blockedReason } : {}),
    completed: fixture.completed ?? false,
    incomplete: fixture.incomplete ?? false,
  };
}

function createAdapter(options: {
  archived: Record<string, boolean>;
  service: Partial<ITCodeAgentService>;
}) {
  return createTCodeTaskServiceAdapter({
    tcodeAgentService: options.service as ITCodeAgentService,
    taskIndexRepo: {
      async isTaskArchived(target: { taskId: string }) {
        return options.archived[target.taskId] ?? false;
      },
    } as never,
    taskIndexSyncer: {
      onSessionTerminalEvent: () => ({ dispose: () => undefined }),
      onSessionReadyEvent: () => ({ dispose: () => undefined }),
    } as never,
  });
}

test("批量预检同源合并为一次调用并按原顺序映射结果与未归档阻断", async () => {
  const batchCalls: unknown[] = [];
  const singleCalls: unknown[] = [];
  const adapter = createAdapter({
    archived: { a: false, b: true, c: false, d: false },
    service: {
      async previewSessionDeletions(params) {
        batchCalls.push(params);
        return {
          results: [
            { preview: preview({ sessionId: "a" }) },
            { preview: preview({ sessionId: "b", blockedReason: "running" }) },
            { preview: preview({ sessionId: "c", completed: true }) },
            { error: { code: "session-data.identity-mismatch" } },
          ],
        };
      },
      async previewSessionDeletion(params) {
        singleCalls.push(params);
        throw new Error("single preview should not be called");
      },
    },
  });

  const result = await adapter.previewArchivedTaskDeletions({
    tasks: [
      task("a", "/repo/a", "id-a"),
      task("b", "/repo/b"),
      task("c", "/repo/a", "id-a"),
      task("d", "/repo/d"),
    ],
  });

  assert.deepEqual(batchCalls, [
    {
      items: [
        { sessionId: "a", workspace: { workspacePath: "/repo/a", workspaceIdentity: "id-a" } },
        { sessionId: "b", workspace: { workspacePath: "/repo/b", workspaceIdentity: undefined } },
        { sessionId: "c", workspace: { workspacePath: "/repo/a", workspaceIdentity: "id-a" } },
        { sessionId: "d", workspace: { workspacePath: "/repo/d", workspaceIdentity: undefined } },
      ],
    },
  ]);
  assert.deepEqual(singleCalls, []);
  assert.deepEqual(
    result.results.map((item) =>
      "preview" in item
        ? {
            sessionId: item.preview.sessionId,
            blockedReason: item.preview.blockedReason,
          }
        : item,
    ),
    [
      { sessionId: "a", blockedReason: "not-archived" },
      { sessionId: "b", blockedReason: "running" },
      { sessionId: "c", blockedReason: undefined },
      { error: { code: "session-data.identity-mismatch" } },
    ],
  );
});

test("旧注入服务没有批量方法时逐项降级并保持结果顺序与错误", async () => {
  const singleCalls: Array<{ sessionId: string; workspacePath: string }> = [];
  const adapter = createAdapter({
    archived: { a: true, b: false, c: false },
    service: {
      async previewSessionDeletion(params) {
        singleCalls.push({
          sessionId: params.sessionId,
          workspacePath: params.workspace.workspacePath,
        });
        if (params.sessionId === "b") {
          throw new Error("session-data.identity-mismatch");
        }
        return preview({
          sessionId: params.sessionId,
          ...(params.sessionId === "c" ? { completed: true } : {}),
        }) as never;
      },
    },
  });

  const result = await adapter.previewArchivedTaskDeletions({
    tasks: [task("a", "/repo/a"), task("b", "/repo/b"), task("c", "/repo/c")],
  });

  assert.deepEqual(singleCalls, [
    { sessionId: "a", workspacePath: "/repo/a" },
    { sessionId: "b", workspacePath: "/repo/b" },
    { sessionId: "c", workspacePath: "/repo/c" },
  ]);
  assert.deepEqual(
    result.results.map((item) =>
      "preview" in item
        ? { sessionId: item.preview.sessionId, blockedReason: item.preview.blockedReason }
        : item,
    ),
    [
      { sessionId: "a", blockedReason: undefined },
      { error: { code: "session-data.identity-mismatch" } },
      { sessionId: "c", blockedReason: undefined },
    ],
  );
});
