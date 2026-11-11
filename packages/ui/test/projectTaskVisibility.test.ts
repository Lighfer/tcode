import assert from "node:assert/strict";
import test from "node:test";
import {
  PROJECT_NODE_INITIAL_TASK_COUNT,
  PROJECT_TASK_PAGE_SIZE,
  selectVisibleProjectTasks,
} from "../src/project-sidebar/projectTaskVisibility.js";

/** 按 task-1、task-2… 生成已排序的会话，模拟 ProjectTaskList 排序后的输入。 */
function createOrderedTasks(count: number): Array<{ taskId: string }> {
  return Array.from({ length: count }, (_, index) => ({ taskId: `task-${index + 1}` }));
}

test("项目节点初始显示 3 条，未分类与未读分区沿用每页 20 条", () => {
  assert.equal(PROJECT_NODE_INITIAL_TASK_COUNT, 3);
  assert.equal(PROJECT_TASK_PAGE_SIZE, 20);
});

test("会话超过初始条数时只显示前 3 条，并提示还有更多", () => {
  const ordered = createOrderedTasks(8);

  const result = selectVisibleProjectTasks(ordered, PROJECT_NODE_INITIAL_TASK_COUNT, null);

  assert.deepEqual(
    result.tasks.map((task) => task.taskId),
    ["task-1", "task-2", "task-3"],
  );
  assert.equal(result.hasMore, true);
});

test("会话不超过初始条数时全部显示，不出现“显示更多”", () => {
  const ordered = createOrderedTasks(3);

  const result = selectVisibleProjectTasks(ordered, PROJECT_NODE_INITIAL_TASK_COUNT, null);

  assert.equal(result.tasks.length, 3);
  assert.equal(result.hasMore, false);
});

test("没有会话时返回空列表且没有更多", () => {
  const result = selectVisibleProjectTasks([], PROJECT_NODE_INITIAL_TASK_COUNT, null);

  assert.deepEqual(result.tasks, []);
  assert.equal(result.hasMore, false);
});

test("点击“显示更多”后每次追加 20 条，直到全部显示", () => {
  const ordered = createOrderedTasks(30);
  let limit = PROJECT_NODE_INITIAL_TASK_COUNT;

  limit += PROJECT_TASK_PAGE_SIZE;
  const firstPage = selectVisibleProjectTasks(ordered, limit, null);
  assert.equal(firstPage.tasks.length, 23);
  assert.equal(firstPage.hasMore, true);

  limit += PROJECT_TASK_PAGE_SIZE;
  const secondPage = selectVisibleProjectTasks(ordered, limit, null);
  assert.equal(secondPage.tasks.length, 30);
  assert.equal(secondPage.hasMore, false);
});

test("选中的会话在已显示范围内时不重复追加", () => {
  const ordered = createOrderedTasks(8);

  const result = selectVisibleProjectTasks(ordered, PROJECT_NODE_INITIAL_TASK_COUNT, "task-2");

  assert.deepEqual(
    result.tasks.map((task) => task.taskId),
    ["task-1", "task-2", "task-3"],
  );
  assert.equal(result.hasMore, true);
});

test("选中的会话在已显示范围之外时追加到已显示会话之后，列表不丢失选中项", () => {
  const ordered = createOrderedTasks(8);

  const result = selectVisibleProjectTasks(ordered, PROJECT_NODE_INITIAL_TASK_COUNT, "task-6");

  assert.deepEqual(
    result.tasks.map((task) => task.taskId),
    ["task-1", "task-2", "task-3", "task-6"],
  );
  assert.equal(result.hasMore, true);
});

test("追加选中会话后已没有更多会话时，不再显示“显示更多”", () => {
  const ordered = createOrderedTasks(4);

  const result = selectVisibleProjectTasks(ordered, PROJECT_NODE_INITIAL_TASK_COUNT, "task-4");

  assert.deepEqual(
    result.tasks.map((task) => task.taskId),
    ["task-1", "task-2", "task-3", "task-4"],
  );
  assert.equal(result.hasMore, false);
});

test("选中的会话不属于当前项目时保持前 3 条不变", () => {
  const ordered = createOrderedTasks(8);

  const result = selectVisibleProjectTasks(
    ordered,
    PROJECT_NODE_INITIAL_TASK_COUNT,
    "task-from-another-project",
  );

  assert.deepEqual(
    result.tasks.map((task) => task.taskId),
    ["task-1", "task-2", "task-3"],
  );
  assert.equal(result.hasMore, true);
});

test("纯函数不修改传入的排序结果", () => {
  const ordered = createOrderedTasks(8);
  const snapshot = ordered.map((task) => task.taskId);

  selectVisibleProjectTasks(ordered, PROJECT_NODE_INITIAL_TASK_COUNT, "task-7");

  assert.deepEqual(
    ordered.map((task) => task.taskId),
    snapshot,
  );
});
