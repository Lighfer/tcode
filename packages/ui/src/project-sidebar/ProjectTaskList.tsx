import { useMemo, useState } from "react";
import type { ProjectTask } from "@tcode/services";
import type { TCodeTaskMeta } from "@tcode/shared";
import { TaskList } from "@/TaskList.js";
import { Button } from "@/components/ui/button.js";
import { toast } from "@/components/ui/toast.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { syncTaskMetaToTaskCaches } from "@/lib/taskListMetaSync.js";
import { compareTCodeTaskListItems } from "@/lib/taskListOrdering.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import type { ProjectSourceSnapshot } from "./contract.js";
import { PROJECT_TASK_PAGE_SIZE, selectVisibleProjectTasks } from "./projectTaskVisibility.js";

/**
 * 任务操作复用原服务和查询缓存；分目录只影响呈现，真实归属始终来自 projectId。
 *
 * `initialVisibleCount` 是首次显示的会话条数，默认与“显示更多”的步长一致；
 * 项目节点传入更小的值，未分类与未读分区不传。
 */
export function ProjectTaskList({
  snapshot,
  tasks,
  activeWorkspacePath,
  activeWorkspaceIdentity,
  activeTaskId,
  onSelectTask,
  sortBy = "updated",
  initialVisibleCount = PROJECT_TASK_PAGE_SIZE,
  renameOnDoubleClick = true,
}: {
  snapshot: ProjectSourceSnapshot;
  tasks: ProjectTask[];
  activeWorkspacePath: string;
  activeWorkspaceIdentity?: string;
  activeTaskId: string | null;
  sortBy?: "created" | "updated";
  initialVisibleCount?: number;
  renameOnDoubleClick?: boolean;
  onSelectTask(path: string, taskId: string, identity?: string, expectedUnreadAt?: number): void;
}) {
  const { intl } = useTCodeIntl();
  const directory = useProjectDirectory();
  const [limit, setLimit] = useState(initialVisibleCount);
  const ordered = useMemo(
    () => [...tasks].sort((a, b) => compareTCodeTaskListItems(a, b, sortBy)),
    [tasks, sortBy],
  );
  const { tasks: visibleTasks, hasMore } = useMemo(
    () => selectVisibleProjectTasks(ordered, limit, activeTaskId),
    [ordered, limit, activeTaskId],
  );
  const groups = useMemo(() => {
    const grouped = new Map<string, ProjectTask[]>();
    for (const task of visibleTasks) {
      const key = task.workspaceIdentity?.trim() || task.workspacePath;
      const bucket = grouped.get(key) ?? [];
      bucket.push(task);
      grouped.set(key, bucket);
    }
    return [...grouped.values()];
  }, [visibleTasks]);
  const mutate = async (
    task: ProjectTask | undefined,
    operation: (
      service: NonNullable<typeof snapshot.source.services.tcodeTaskService>,
      task: ProjectTask,
    ) => Promise<TCodeTaskMeta>,
    membership?: { pinned: boolean; archived: boolean },
  ): Promise<TCodeTaskMeta | null> => {
    if (!task || !snapshot.online || snapshot.error) return null;
    try {
      const service = directory
        ? await directory.prepareTaskService(snapshot.source.key, task)
        : snapshot.source.services.tcodeTaskService;
      const meta = await operation(service, task);
      syncTaskMetaToTaskCaches({
        workspacePath: task.workspacePath,
        workspaceIdentity: task.workspaceIdentity,
        task: meta,
        membership: membership ?? { pinned: task.pinned, archived: task.archived },
      });
      await directory?.refresh(snapshot.source.key);
      return meta;
    } catch {
      toast(intl.formatMessage({ id: "project.taskActionFailed" }));
      return null;
    }
  };
  return (
    <div className="min-w-0 space-y-1">
      {groups.map((items) => {
        const first = items[0]!;
        const workspaceKey = first.workspaceIdentity?.trim() || first.workspacePath;
        const find = (id: string) => items.find((task) => task.taskId === id);
        const target = (task: ProjectTask) => ({
          workspacePath: task.workspacePath,
          workspaceIdentity: task.workspaceIdentity,
          taskId: task.taskId,
        });
        return (
          <div key={workspaceKey}>
            {groups.length > 1 ? (
              <p
                className="truncate pl-8 text-ui-xs text-foreground-subtlest"
                title={first.workspacePath}
              >
                {first.workspacePath}
              </p>
            ) : null}
            <TaskList
              workspacePath={first.workspacePath}
              workspaceIdentity={first.workspaceIdentity}
              remoteSessionId={snapshot.source.remoteSessionId}
              tasks={items}
              pinnedTasks={items.filter((task) => task.pinned)}
              activeTaskId={activeTaskId}
              isWorkspaceActive={
                workspaceKey === (activeWorkspaceIdentity?.trim() || activeWorkspacePath)
              }
              showCreateButton={false}
              showFooter={false}
              showEmptyState={false}
              allowProjectDrag
              renameOnDoubleClick={renameOnDoubleClick}
              readOnlyReason={
                !snapshot.online || snapshot.error
                  ? intl.formatMessage({ id: "project.offline" })
                  : undefined
              }
              onSelectTask={(id) => {
                const task = find(id);
                if (task)
                  onSelectTask(task.workspacePath, id, task.workspaceIdentity, task.unreadAt);
              }}
              onRenameTask={(id, title) =>
                mutate(find(id), (service, task) => service.renameTask({ ...target(task), title }))
              }
              onSetTaskPinned={(id, pinned) =>
                mutate(
                  find(id),
                  (service, task) => service.setTaskPinned({ ...target(task), pinned }),
                  { pinned, archived: false },
                )
              }
              onArchiveTask={(id) =>
                mutate(find(id), (service, task) => service.archiveTask(target(task)), {
                  pinned: false,
                  archived: true,
                })
              }
              onSetTaskUnread={(id, unread) =>
                mutate(find(id), (service, task) =>
                  service.setTaskUnread({
                    ...target(task),
                    unread,
                    ...(!unread ? { expectedUnreadAt: task.unreadAt } : {}),
                  }),
                )
              }
            />
          </div>
        );
      })}
      {hasMore ? (
        <Button
          variant="ghost"
          size="sm"
          className="ml-6"
          onClick={() => setLimit((count) => count + PROJECT_TASK_PAGE_SIZE)}
        >
          {intl.formatMessage({ id: "taskList.showMore" })}
        </Button>
      ) : null}
    </div>
  );
}
