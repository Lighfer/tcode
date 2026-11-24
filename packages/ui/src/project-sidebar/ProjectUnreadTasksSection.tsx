import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { compareTCodeTaskListItems } from "@/lib/taskListOrdering.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { ProjectTaskList } from "./ProjectTaskList.js";
import { selectProjectUnreadTasks } from "./unreadTasks.js";
import type { LogicalProjectsProps } from "./contract.js";

/** 未读视图只派生根Provider集合，沿原任务行保留置顶、CAS和Host路由。 */
export function ProjectUnreadTasksSection({
  showEmptyState = true,
  ...props
}: Omit<LogicalProjectsProps, "onCreateTask" | "onOpenFiles"> & { showEmptyState?: boolean }) {
  const directory = useProjectDirectory();
  const { intl } = useTCodeIntl();
  const [visible, setVisible] = useState(20);
  const rows = useMemo(
    () =>
      selectProjectUnreadTasks(directory?.snapshots ?? []).sort((a, b) =>
        compareTCodeTaskListItems(a.task, b.task, props.sortBy ?? "updated"),
      ),
    [directory?.snapshots, props.sortBy],
  );
  if (!directory) return null;
  const loading = directory.snapshots.some((snapshot) => snapshot.loading);
  const failed = directory.snapshots.some((snapshot) => snapshot.error);
  return (
    <div className="min-w-0 space-y-1" data-testid="project-unread-tasks">
      {rows.slice(0, visible).map(({ snapshot, task }) => (
        <ProjectTaskList
          key={JSON.stringify([
            snapshot.source.key,
            task.workspaceIdentity?.trim() || task.workspacePath,
            task.taskId,
          ])}
          {...props}
          snapshot={snapshot}
          tasks={[task]}
          renameOnDoubleClick={false}
        />
      ))}
      {!rows.length && showEmptyState ? (
        <div className="px-3 py-2 text-ui-base text-foreground-subtle">
          {intl.formatMessage({
            id: loading
              ? "common.loading"
              : failed
                ? "project.loadFailed"
                : "taskList.noUnreadTasks",
          })}
        </div>
      ) : null}
      {rows.length > visible ? (
        <Button variant="ghost" size="sm" onClick={() => setVisible((current) => current + 20)}>
          {intl.formatMessage({ id: "taskList.showMore" })}
        </Button>
      ) : null}
    </div>
  );
}
