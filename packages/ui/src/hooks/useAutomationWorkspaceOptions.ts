import { useMemo } from "react";
import { resolveWorkspaceKey } from "@tcode/shared";
import { useProjectDirectory } from "@/project-sidebar/index.js";
import { useOptionalTabStore } from "@/store/TabStoreProvider.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { buildAutomationWorkspaceOptions } from "@/settings/automationWorkspaceOptions.js";

/** 项目候选与侧栏共用根层只读投影；本 Hook 不另发查询或维护目录归属。 */
export function useAutomationWorkspaceOptions() {
  const directory = useProjectDirectory();
  const tabs = useOptionalTabStore((state) => state.tabs);
  return useMemo(
    () => buildAutomationWorkspaceOptions(tabs, directory?.snapshots),
    [directory?.snapshots, tabs],
  );
}

/** 当前任务读取持库归属，未提交草稿读取原草稿作用域；不按相同目录猜项目。 */
export function useAutomationProjectId(
  workspacePath?: string | null,
  workspaceIdentity?: string,
): string | null {
  const directory = useProjectDirectory();
  const key = workspacePath ? resolveWorkspaceKey({ workspacePath, workspaceIdentity }) : "";
  const workspace = useTCodeSessionStore((state) => state.workspaces[key]);
  if (!workspacePath || !workspace) return null;
  return workspace.activeTaskId
    ? (directory?.findTask(workspacePath, workspaceIdentity, workspace.activeTaskId)?.task
        .projectId ?? null)
    : (workspace.draftProjectId ?? null);
}
