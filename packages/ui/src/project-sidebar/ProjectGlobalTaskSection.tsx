import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { createProjectTaskServiceResolver } from "./projectTaskServiceResolver.js";
import { useMemo } from "react";
import { WorkspacePinnedTasksSection } from "@/WorkspacePinnedTasksSection.js";
import { WorkspaceTimelineTasksSection } from "@/WorkspaceTimelineTasksSection.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import type { LogicalProjectsProps } from "./LogicalProjects.js";
import { buildProjectWorkspaceTabs } from "./projectWorkspaceTabs.js";

/** 时间线和置顶区按任务实际 cwd 操作，覆盖尚未打开 workspace tab 的项目。 */
export function ProjectGlobalTaskSection({
  kind,
  retainedTabs,
  ...props
}: Omit<LogicalProjectsProps, "onCreateTask" | "onOpenFiles"> & {
  kind: "pinned" | "timeline";
  retainedTabs: WorkspaceTabState[];
  onOpenFileTree?: Parameters<typeof WorkspacePinnedTasksSection>[0]["onOpenFileTree"];
}) {
  const directory = useProjectDirectory();
  const sessionBindings = useRemoteWorkspaceSessionStore(
    (state) => state.sessionIdByWorkspaceIdentity,
  );
  const workspaceTabs = useMemo(
    () => buildProjectWorkspaceTabs(directory?.snapshots ?? [], retainedTabs, sessionBindings),
    [directory?.snapshots, retainedTabs, sessionBindings],
  );
  const resolveProjectTaskServices = useMemo(
    () => (directory ? createProjectTaskServiceResolver(directory) : undefined),
    [directory],
  );
  const projectItems = useMemo(
    () =>
      directory?.snapshots.flatMap((snapshot) =>
        snapshot.tree.tasks.filter(
          (task) => !task.archived && (kind === "pinned" ? task.pinned : !task.pinned),
        ),
      ) ?? [],
    [directory?.snapshots, kind],
  );
  if (!directory) return null;
  // 继续复用原时间线的日期分组、全局时间排序及置顶区的交互，不另建一套任务列表。
  return kind === "pinned" ? (
    <WorkspacePinnedTasksSection
      {...props}
      workspaceTabs={workspaceTabs}
      resolveProjectTaskServices={resolveProjectTaskServices}
      projectItems={projectItems}
      taskSortBy={props.sortBy ?? "updated"}
    />
  ) : (
    <WorkspaceTimelineTasksSection
      {...props}
      workspaceTabs={workspaceTabs}
      resolveProjectTaskServices={resolveProjectTaskServices}
      projectItems={projectItems}
      taskSortBy={props.sortBy ?? "updated"}
    />
  );
}
