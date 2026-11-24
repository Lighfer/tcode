import assert from "node:assert/strict";
import test from "node:test";
import { createAppControlService } from "../src/app-control/index.js";
import type { AppControlServiceDependencies } from "../src/app-control/contract.js";
import type { ProjectTask } from "../src/project/contract.js";

function makeTask(overrides: Partial<ProjectTask> = {}): ProjectTask {
  return {
    taskId: "session-target",
    projectId: "proj-1",
    hostId: "local",
    workspacePath: "/repo/a",
    workspaceIdentity: "id-a",
    title: "Old Title",
    status: "completed",
    archived: false,
    pinned: false,
    updatedAt: 10_000,
    ...overrides,
  } as ProjectTask;
}

test("createAppControlService 严格按 workspaceIdentity 隔离会话并经唯一端口执行 rename/open", async () => {
  const renamed: Array<{ taskId: string; title: string }> = [];
  const opened: Array<{ sessionId: string; uiTarget?: string }> = [];
  const callerTask = makeTask({ taskId: "session-caller" });
  const targetTask = makeTask({ taskId: "session-target", workspaceIdentity: "id-a" });
  const otherIdentityTask = makeTask({
    taskId: "session-other-id",
    workspacePath: "/repo/a",
    workspaceIdentity: "id-b",
  });

  const deps: AppControlServiceDependencies = {
    sourceServerId: "local",
    projects: {
      async readTree() {
        return {
          projects: [{ id: "proj-1", hostId: "local", deleted: false, name: "P1", roots: [] }],
          tasks: [callerTask, targetTask, otherIdentityTask],
        } as unknown as Awaited<ReturnType<AppControlServiceDependencies["projects"]["readTree"]>>;
      },
      async readProjects() {
        return [
          { id: "proj-1", hostId: "local", deleted: false, name: "P1", roots: [] },
        ] as unknown as Awaited<
          ReturnType<AppControlServiceDependencies["projects"]["readProjects"]>
        >;
      },
    } as AppControlServiceDependencies["projects"],
    tasks: {
      async getTaskMeta() {
        return undefined;
      },
      async listTaskList() {
        return [];
      },
      async renameTask(input) {
        renamed.push({ taskId: input.taskId, title: input.title });
      },
      async setTaskPinned() {},
      async archiveTask() {},
      async unarchiveTask() {},
    },
    agent: {} as AppControlServiceDependencies["agent"],
    models: {
      getView: async () => ({ providers: [], defaultSelection: null }) as never,
    },
    navigation: {
      async openSession(input) {
        opened.push({ sessionId: input.session.sessionId, uiTarget: input.uiTarget });
        return input.uiTarget === undefined
          ? { status: "opened" }
          : { status: "opened", uiTarget: input.uiTarget };
      },
    },
  };

  const service = createAppControlService(deps);
  const controller = new AbortController();
  const context = await service.bind({
    callerSessionId: "session-caller",
    workspacePath: "/repo/a",
    workspaceIdentity: "id-a",
    connectionId: "conn-1",
    sourceServerId: "local",
    signal: controller.signal,
    assertCurrent: () => undefined,
  });

  const resolved = {
    kind: "app" as const,
    sourceServerId: "local",
    workspacePath: "/repo/a",
    workspaceIdentity: "id-a",
    sessionId: "session-target",
    project: { kind: "app" as const, projectId: "proj-1", sourceServerId: "local" },
  };

  await service.control.renameSession(context, {
    session: resolved,
    title: "New Title",
    requestId: "req-1",
  });
  assert.deepEqual(renamed, [{ taskId: "session-target", title: "New Title" }]);

  const openRes = await service.control.openSession(context, {
    session: resolved,
  });
  assert.deepEqual(openRes, { status: "opened" });
  assert.deepEqual(opened, [{ sessionId: "session-target", uiTarget: undefined }]);

  // 即使 workspacePath 相同，若 workspaceIdentity 不匹配也必须拒绝访问。
  await assert.rejects(
    service.control.renameSession(context, {
      session: {
        ...resolved,
        sessionId: "session-other-id",
        workspaceIdentity: "id-wrong",
      },
      title: "Hijack",
      requestId: "req-2",
    }),
    /authorized source/iu,
  );
});
