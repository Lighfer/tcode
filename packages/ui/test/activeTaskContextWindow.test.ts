import assert from "node:assert/strict";
import test from "node:test";
import { selectActiveTaskContextWindow } from "../src/store/tcodeSessionStoreSelectors.js";
import {
  DEFAULT_TASK_RUNTIME_STATE,
  getDefaultWorkspaceState,
  type TCodeSessionStoreState,
  type TaskRuntimeState,
  type WorkspaceTCodeUIState,
} from "../src/store/tcodeSessionStoreTypes.js";

function createState(
  workspaces: Record<string, Partial<WorkspaceTCodeUIState>>,
): TCodeSessionStoreState {
  const merged = Object.fromEntries(
    Object.entries(workspaces).map(([key, value]) => [
      key,
      { ...getDefaultWorkspaceState(), ...value },
    ]),
  );
  // 选择器只读取 workspaces，其余 action 与本测试无关。
  return { workspaces: merged } as unknown as TCodeSessionStoreState;
}

function runtime(overrides: Partial<TaskRuntimeState>): TaskRuntimeState {
  return { ...DEFAULT_TASK_RUNTIME_STATE, ...overrides };
}

test("优先使用模型状态写入的上下文窗口", () => {
  const state = createState({
    "/work": {
      activeTaskId: "task-1",
      taskRuntimeByTaskId: {
        "task-1": runtime({
          contextWindow: 200_000,
          usage: { used: 10, size: 128_000 },
        }),
      },
    },
  });

  assert.equal(selectActiveTaskContextWindow(state, "/work"), 200_000);
});

test("模型状态尚未写入时回落到 usage 上报的窗口", () => {
  const state = createState({
    "/work": {
      activeTaskId: "task-1",
      taskRuntimeByTaskId: {
        "task-1": runtime({ contextWindow: null, usage: { used: 10, size: 128_000 } }),
      },
    },
  });

  assert.equal(selectActiveTaskContextWindow(state, "/work"), 128_000);
});

test("没有激活任务时返回 null，不猜测默认窗口", () => {
  const state = createState({
    "/work": {
      activeTaskId: null,
      taskRuntimeByTaskId: { "task-1": runtime({ contextWindow: 200_000 }) },
    },
  });

  assert.equal(selectActiveTaskContextWindow(state, "/work"), null);
});

test("激活任务还没有运行态或没有上报窗口时返回 null", () => {
  const withoutRuntime = createState({ "/work": { activeTaskId: "task-1" } });
  assert.equal(selectActiveTaskContextWindow(withoutRuntime, "/work"), null);

  const withoutWindow = createState({
    "/work": {
      activeTaskId: "task-1",
      taskRuntimeByTaskId: { "task-1": runtime({ contextWindow: null, usage: null }) },
    },
  });
  assert.equal(selectActiveTaskContextWindow(withoutWindow, "/work"), null);
});

test("远程 workspace 按 identity 读取，不读同路径的另一个窗口", () => {
  const state = createState({
    "/work": {
      activeTaskId: "local-task",
      taskRuntimeByTaskId: { "local-task": runtime({ contextWindow: 64_000 }) },
    },
    "wsl:Debian:/work": {
      activeTaskId: "wsl-task",
      taskRuntimeByTaskId: { "wsl-task": runtime({ contextWindow: 256_000 }) },
    },
  });

  assert.equal(selectActiveTaskContextWindow(state, "/work", "wsl:Debian:/work"), 256_000);
  assert.equal(selectActiveTaskContextWindow(state, "/work"), 64_000);
});
