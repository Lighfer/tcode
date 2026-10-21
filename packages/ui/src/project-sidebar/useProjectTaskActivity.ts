import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { useMemo } from "react";
import { useGlobalTaskList } from "@/hooks/useGlobalTaskList.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { attachTaskListRowActivity, getTaskListRowActivity } from "@/v4/taskListRowActivity.js";
import { stabilizeTaskListItems } from "@/v4/taskListItemStabilization.js";
import type { ProjectSourceSnapshot } from "./contract.js";
import { projectTaskKey } from "./view.js";
import { buildProjectWorkspaceTabs } from "./projectWorkspaceTabs.js";

/**
 * 原 Controller 以 existing-only 观察活跃 Agent；扩大读取目录不启动历史项目的 Agent。
 * 项目树仍决定行集合、归属和未读，Controller 仅补活动、待审批和工作流状态。
 */
export function useProjectTaskActivity(
  snapshots: ProjectSourceSnapshot[],
): ProjectSourceSnapshot[] {
  const base = useBaseWorkspaceServices();
  const sessionBindings = useRemoteWorkspaceSessionStore(
    (state) => state.sessionIdByWorkspaceIdentity,
  );
  const scopes = buildProjectWorkspaceTabs(
    snapshots.filter((item) => item.online && !item.error),
    [],
    sessionBindings,
  );
  const scopeSignature = JSON.stringify(scopes);
  const workspaceTabs = useMemo(
    () => (base.windowControllerService ? scopes : []),
    [base, scopeSignature],
  );
  const { items } = useGlobalTaskList({
    kind: "active",
    workspaceTabs,
    sortBy: "updated",
    searchQuery: "",
    expanded: true,
    collapsedLimit: 20,
  });
  return useMemo(() => {
    const activities = new Map(items.map((item) => [projectTaskKey(item), item]));
    return snapshots.map((snapshot) => ({
      ...snapshot,
      tree: {
        ...snapshot.tree,
        tasks: stabilizeTaskListItems(
          snapshot.tree.tasks,
          snapshot.tree.tasks.map((task) => {
            const live = activities.get(projectTaskKey(task));
            const activity = live ? getTaskListRowActivity(live) : null;
            return activity
              ? attachTaskListRowActivity(
                  {
                    ...task,
                    updatedAt: activity.lastActivityAt,
                    status: live!.status,
                    pendingInteraction: live!.pendingInteraction,
                  },
                  activity,
                )
              : task;
          }),
        ),
      },
    }));
  }, [items, snapshots]);
}
