/** 项目节点展开后会话列表的初始显示条数；规格见 CONTRACT.md。 */
export const PROJECT_NODE_INITIAL_TASK_COUNT = 3;

/** “显示更多”每次追加的条数，同时是未分类、未读分区的初始显示条数。 */
export const PROJECT_TASK_PAGE_SIZE = 20;

interface VisibleProjectTasks<TTask> {
  /** 当前应渲染的会话，顺序与排序结果一致，被追加的选中会话排在最后。 */
  tasks: TTask[];
  /** 排序结果中是否还有未显示的会话。 */
  hasMore: boolean;
}

/**
 * 从已排序的会话中取出当前应显示的部分。
 *
 * 选中的会话不在前 `limit` 条内时追加到末尾，避免折叠后用户看不到当前所在的会话；
 * 追加后仍以实际显示条数判断是否还有更多，因此不会出现无内容可展开的按钮。
 * 不修改传入的数组。
 */
export function selectVisibleProjectTasks<TTask extends { taskId: string }>(
  ordered: readonly TTask[],
  limit: number,
  activeTaskId: string | null,
): VisibleProjectTasks<TTask> {
  const tasks = ordered.slice(0, limit);

  if (activeTaskId && !tasks.some((task) => task.taskId === activeTaskId)) {
    const activeTask = ordered.find((task) => task.taskId === activeTaskId);
    if (activeTask) {
      tasks.push(activeTask);
    }
  }

  return { tasks, hasMore: ordered.length > tasks.length };
}
