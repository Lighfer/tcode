import { useEffect, useRef } from "react";
import { buildRemoteWorkspaceIdentity } from "@tcode/shared";
import { syncTaskUnreadFromStatusWorkspaceEvent } from "@/lib/taskStatusUnreadSync.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { useTabStoreApi } from "@/store/TabStoreProvider.js";
import { logger } from "@/logger.js";
import type { ProjectDirectoryView, ProjectSource, ProjectSourceSnapshot } from "./contract.js";
import { ForegroundUnreadLifecycle } from "./foregroundUnreadLifecycle.js";

/** 根层接入原后台未读处理，并补充前台完成的失焦/聚焦；不复制持久未读状态。 */
export function useProjectForegroundUnread(
  snapshots: ProjectSourceSnapshot[],
  sources: ProjectSource[],
  refresh: () => Promise<void>,
  prepareTaskService: ProjectDirectoryView["prepareTaskService"],
): void {
  const tabs = useTabStoreApi();
  const current = useRef({ snapshots, refresh, prepareTaskService });
  current.current = { snapshots, refresh, prepareTaskService };
  const lifecycle = useRef<ForegroundUnreadLifecycle | null>(null);
  if (!lifecycle.current)
    lifecycle.current = new ForegroundUnreadLifecycle({
      service(target) {
        return {
          setTaskUnread: async (input) => {
            const service = await current.current.prepareTaskService(target.sourceKey, target);
            return service.setTaskUnread(input);
          },
        };
      },
      isViewing(target) {
        const tab = tabs.getState();
        const state = useTCodeSessionStore.getState();
        const route = state.taskNavHistory.entries[state.taskNavHistory.cursor];
        return (
          route?.kind === "task" &&
          route.taskId === target.taskId &&
          (route.workspaceIdentity || route.workspacePath) ===
            (target.workspaceIdentity || target.workspacePath) &&
          (tab.activeWorkspaceIdentity || tab.activeWorkspacePath) ===
            (target.workspaceIdentity || target.workspacePath) &&
          state.getWorkspaceState(target.workspacePath, target.workspaceIdentity).activeTaskId ===
            target.taskId
        );
      },
      changed: () => current.current.refresh(),
      failed: (error) => logger.warn("[项目目录] 前台完成提醒同步失败", { error }),
    });
  const scopeKey = JSON.stringify(
    snapshots
      .filter((item) => item.online && !item.error)
      .map(({ source, tree }) => [
        source.key,
        [
          ...new Set([
            ...tree.tasks.map((task) => task.workspacePath),
            ...tree.projects.flatMap((project) => project.roots.map((root) => root.rootPath)),
          ]),
        ].sort(),
      ]),
  );
  useEffect(() => {
    const owner = lifecycle.current!;
    owner.activate();
    const subscriptions = current.current.snapshots
      .filter((item) => item.online && !item.error)
      .flatMap(({ source, tree }) => {
        const scopes = new Map(
          tree.tasks.map((task) => [
            task.workspaceIdentity || task.workspacePath,
            { workspacePath: task.workspacePath, workspaceIdentity: task.workspaceIdentity },
          ]),
        );
        for (const project of tree.projects)
          for (const root of project.roots) {
            const identity =
              root.workspaceIdentity ||
              (source.target
                ? buildRemoteWorkspaceIdentity(root.rootPath, source.target)
                : undefined);
            if (source.key !== "local" && !identity) continue;
            scopes.set(identity || root.rootPath, {
              workspacePath: root.rootPath,
              workspaceIdentity: identity,
            });
          }
        return [...scopes.values()].map((scope) =>
          source.services.tcodeTaskService.onDynamicWorkspaceEvent(scope)((event) => {
            if (event.type !== "workspace_task_list_changed") return;
            syncTaskUnreadFromStatusWorkspaceEvent({
              event,
              activeWorkspace: {
                workspacePath: tabs.getState().activeWorkspacePath ?? "",
                workspaceIdentity: tabs.getState().activeWorkspaceIdentity ?? undefined,
              },
              readActiveWorkspace: () => ({
                workspacePath: tabs.getState().activeWorkspacePath ?? "",
                workspaceIdentity: tabs.getState().activeWorkspaceIdentity ?? undefined,
              }),
              service: {
                setTaskUnread: async (input) => {
                  const service = await current.current.prepareTaskService(source.key, input);
                  return service.setTaskUnread(input);
                },
              },
            });
            owner.receive(source.key, event);
            if (document.hidden || !document.hasFocus()) void owner.leave();
          }),
        );
      });
    const leave = () => {
      void owner.leave();
    };
    const focus = () => {
      if (!document.hidden) void owner.focus();
    };
    const visibility = () => (document.hidden ? leave() : focus());
    window.addEventListener("blur", leave);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visibility);
    const stopNavigation = useTCodeSessionStore.subscribe(() => {
      if (document.hasFocus()) focus();
    });
    return () => {
      subscriptions.forEach((subscription) => subscription.dispose());
      stopNavigation();
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [scopeKey, sources]);
  useEffect(() => () => lifecycle.current?.dispose(), []);
}
