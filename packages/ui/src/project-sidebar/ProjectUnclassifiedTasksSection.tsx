import { Cloud } from "lucide-react";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { ProjectTaskList } from "./ProjectTaskList.js";
import type { LogicalProjectsProps } from "./contract.js";

/**
 * 未归类活动任务只在侧栏的任务区域展示。
 * 复用项目树和原任务行操作；项目区域及旧 conversation 列表不能再次展示这些事实。
 */
export function ProjectUnclassifiedTasksSection({
  emptyMessage,
  ...props
}: LogicalProjectsProps & { emptyMessage?: string }) {
  const directory = useProjectDirectory();
  if (!directory) return null;
  const groups = directory.snapshots
    .map((snapshot) => ({
      snapshot,
      tasks: snapshot.tree.tasks.filter(
        (task) => task.projectId === null && !task.archived && !task.pinned,
      ),
    }))
    .filter((group) => group.tasks.length > 0);
  if (groups.length === 0) {
    return emptyMessage ? (
      <div className="px-3 py-2 text-ui-base text-foreground-subtle">{emptyMessage}</div>
    ) : null;
  }
  return (
    <div className="min-w-0 space-y-2" data-testid="logical-unclassified-tasks">
      {groups.map(({ snapshot, tasks }) => (
        <div key={snapshot.source.key}>
          {snapshot.source.key !== "local" ? (
            <div className="flex items-center gap-2 px-2 text-ui-xs text-foreground-subtle">
              <Cloud className="size-3.5" />
              <span className="min-w-0 flex-1 truncate">{snapshot.source.label}</span>
            </div>
          ) : null}
          <ProjectTaskList {...props} snapshot={snapshot} tasks={tasks} />
        </div>
      ))}
    </div>
  );
}
