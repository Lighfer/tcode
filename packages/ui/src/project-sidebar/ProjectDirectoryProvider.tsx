import { useProjectForegroundUnread } from "./useProjectForegroundUnread.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { sanitizeRemoteConnectionLog } from "@tcode/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ProjectTree } from "@tcode/services";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";
import type { ProjectDirectoryView, ProjectSourceSnapshot } from "./contract.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { prepareProjectWorkspaceNavigation } from "./prepareWorkspaceNavigation.js";
import { useProjectSources } from "./useProjectSources.js";
import { ProjectEditorDialog } from "./ProjectEditorDialog.js";
import {
  cleanAutoArchivedTasks,
  countUnreadTasksSinceBaseline,
  mergeBaselineForHosts,
  projectUnreadProjection,
  readNavigationStamp,
  readTreeWithNavigationGuard,
  type UnreadAtBaseline,
} from "./view.js";
import { useTabStoreApi } from "@/store/TabStoreProvider.js";
import { useProjectTaskActivity } from "./useProjectTaskActivity.js";
import { TaskRevealDirectoryContext, useTaskRevealController } from "./task-reveal.js";

const emptyTree = (): ProjectTree => ({ projects: [], tasks: [] });
const Context = createContext<ProjectDirectoryView | null>(null);
const PROJECT_TREE_CHANGED = "projects:tree-changed";
const defaultUnreadBaseline: UnreadAtBaseline = new Map();

/**
 * 根层仅持有服务投影。单个 Host 一次取数，事件期间发生的新变化在当前查询结束后重读。
 * effect 代际阻止断连、代理替换及卸载后的旧结果写回；界面关闭不会取消 Host 内的任务。
 */
export function ProjectDirectoryProvider({
  children,
  unreadBaseline = defaultUnreadBaseline,
}: {
  children: ReactNode;
  unreadBaseline?: UnreadAtBaseline;
}) {
  const sources = useProjectSources();
  const platform = usePlatform();
  const base = useBaseWorkspaceServices();
  const tabs = useTabStoreApi();
  const [snapshots, setSnapshots] = useState<ProjectSourceSnapshot[]>([]);
  const [editor, setEditor] = useState<{ sourceKey: string; projectId?: string } | null>(null);
  const taskRevealDirectory = useTaskRevealController();
  const currentSnapshots = useRef(snapshots);
  currentSnapshots.current = snapshots;
  const navigationSequence = useRef(0);
  const navigationStamp = useCallback(() => readNavigationStamp(tabs), [tabs]);

  useEffect(
    () => () => {
      navigationSequence.current += 1;
    },
    [],
  );
  const refreshers = useRef(new Map<string, () => Promise<void>>());
  useEffect(() => {
    let disposed = false;
    const disposables: Array<{ dispose(): void }> = [];
    const acceptedTrees = new Map<string, ProjectTree>();
    refreshers.current = new Map();
    setSnapshots((previous) => {
      const next = previous
        .filter(
          (snapshot) =>
            !sources.some(
              (source) =>
                source.services === snapshot.source.services && source.key !== snapshot.source.key,
            ),
        )
        .map((snapshot) => ({ ...snapshot, online: false, loading: false }));
      for (const source of sources) {
        const index = next.findIndex((snapshot) => snapshot.source.key === source.key);
        const snapshot = {
          source,
          tree: index >= 0 ? next[index]!.tree : emptyTree(),
          loading: Boolean(source.services.projectService),
          online: true,
          ...(!source.services.projectService ? { error: "project.service-unavailable" } : {}),
        };
        if (index >= 0) next[index] = snapshot;
        else next.push(snapshot);
      }
      return next;
    });
    for (const source of sources) {
      const service = source.services.projectService;
      if (!service) continue;
      let flight: Promise<void> | null = null;
      let dirty = false;
      let migration: Promise<void> | undefined;
      const refresh = (): Promise<void> => {
        if (disposed) return Promise.resolve();
        dirty = true;
        if (flight) return flight;
        flight = (async () => {
          while (dirty && !disposed) {
            dirty = false;
            try {
              if (source.key !== "local" && source.retainedRoots.length) {
                migration ??= service
                  .migrateRetainedProjects(source.retainedRoots)
                  .catch((error) => {
                    migration = undefined;
                    throw error;
                  });
                await migration;
              }
              const { tree, navigatedDuringRead } = await readTreeWithNavigationGuard(() =>
                service.readTree({ includeDeleted: true }),
              );
              // 根远端没有桌面 session 注册记录，必须先确认来源再公开任务，不能临时归入本机。
              if (
                !disposed &&
                source.services === base &&
                tree.hostIdentity &&
                source.key !== tree.hostIdentity
              ) {
                useRemoteWorkspaceSessionStore
                  .getState()
                  .bindBaseHostIdentity(base, tree.hostIdentity);
                continue;
              }
              if (!disposed) {
                cleanAutoArchivedTasks(acceptedTrees.get(source.key), tree, navigatedDuringRead);
                acceptedTrees.set(source.key, tree);
                setSnapshots((current) =>
                  current.map((snapshot) =>
                    snapshot.source.key === source.key
                      ? {
                          source,
                          tree,
                          online: true,
                          loading: false,
                        }
                      : snapshot,
                  ),
                );
              }
            } catch (error) {
              if (!disposed) {
                logger.warn("[项目目录] 读取所属 Host 项目树失败", {
                  remote: source.key !== "local",
                  message: sanitizeRemoteConnectionLog(
                    error instanceof Error ? error.message : String(error),
                  ),
                });
                setSnapshots((current) =>
                  current.map((snapshot) =>
                    snapshot.source.key === source.key
                      ? {
                          ...snapshot,
                          loading: false,
                          error: error instanceof Error ? error.message : String(error),
                        }
                      : snapshot,
                  ),
                );
              }
            }
          }
        })().finally(() => {
          flight = null;
        });
        return flight;
      };
      refreshers.current.set(source.key, refresh);
      disposables.push(
        service.onDidChange(() => {
          void refresh();
        }),
      );
      void refresh();
    }
    const refreshAll = () => {
      for (const refresh of refreshers.current.values()) void refresh();
    };
    const onMessage = base.broadcastService?.onMessage((message) => {
      if (message.channel === PROJECT_TREE_CHANGED) refreshAll();
    });
    window.addEventListener("focus", refreshAll);
    return () => {
      disposed = true;
      for (const disposable of disposables) disposable.dispose();
      onMessage?.dispose();
      window.removeEventListener("focus", refreshAll);
    };
  }, [base, sources]);
  const refresh = useCallback(async (sourceKey?: string) => {
    const requests = sourceKey
      ? [refreshers.current.get(sourceKey)?.()]
      : [...refreshers.current.values()].map((request) => request());
    await Promise.all(requests);
  }, []);
  const prepareTaskService = useCallback<ProjectDirectoryView["prepareTaskService"]>(
    async (sourceKey, task) => {
      const snapshot = currentSnapshots.current.find((item) => item.source.key === sourceKey);
      if (!snapshot?.online || snapshot.error) throw new Error("任务所属设备未连接");
      const isCurrent = () => {
        const latest = currentSnapshots.current.find((item) => item.source.key === sourceKey);
        return Boolean(
          latest?.online && !latest.error && latest.source.services === snapshot.source.services,
        );
      };
      const routed = await prepareProjectWorkspaceNavigation({
        source: snapshot.source,
        ...task,
        platform,
        isCurrent,
      });
      if (!routed || !isCurrent()) throw new Error("任务所属连接已变化");
      const service = routed.remoteSessionId
        ? useRemoteWorkspaceSessionStore.getState().sessionsById[routed.remoteSessionId]?.services
            .tcodeTaskService
        : snapshot.source.services.tcodeTaskService;
      if (!service) throw new Error("任务所属连接未就绪");
      return service;
    },
    [platform],
  );
  useProjectForegroundUnread(snapshots, sources, refresh, prepareTaskService);
  const navigateWorkspace = useCallback<ProjectDirectoryView["navigateWorkspace"]>(
    async (sourceKey, path, identity, onReady, options) => {
      const snapshot = currentSnapshots.current.find((item) => item.source.key === sourceKey);
      if (!snapshot?.online || snapshot.error) throw new Error("项目所属设备未连接");
      const sequence = ++navigationSequence.current;
      const stamp = navigationStamp();
      const isCurrent = () => {
        const current = currentSnapshots.current.find((item) => item.source.key === sourceKey);
        return (
          sequence === navigationSequence.current &&
          navigationStamp() === stamp &&
          Boolean(
            current?.online &&
            !current.error &&
            current.source.services === snapshot.source.services,
          )
        );
      };
      const target = await prepareProjectWorkspaceNavigation({
        source: snapshot.source,
        workspacePath: path,
        workspaceIdentity: identity,
        platform,
        isCurrent,
      });
      if (!target || !isCurrent()) return;
      // 文件面板归属于发起点击的任务。先切换工作区会让回调写入旧面板、随后被新作用域隐藏；
      // 文件浏览只准备连接，任务导航仍按原流程激活或添加目标工作区。
      if (options?.activateWorkspace !== false) {
        if (
          !tabs.getState().activateTabByPath(target.workspacePath, {
            workspaceIdentity: target.workspaceIdentity,
          })
        )
          tabs
            .getState()
            .addTab(target.workspacePath, { ...target, remoteTarget: snapshot.source.target });
      }
      onReady(target);
    },
    [navigationStamp, platform, tabs],
  );
  useEffect(() => {
    mergeBaselineForHosts(snapshots, unreadBaseline);
  }, [snapshots, unreadBaseline]);
  const projectedSnapshots = useProjectTaskActivity(snapshots);
  const value = useMemo<ProjectDirectoryView>(
    () => ({
      snapshots: projectedSnapshots,
      refresh,
      navigateWorkspace,
      prepareTaskService,
      editProject: (sourceKey, projectId) => setEditor({ sourceKey, projectId }),
      openProjectDraft: async (sourceKey, projectId, onCreateTask) => {
        const source = currentSnapshots.current.find((item) => item.source.key === sourceKey);
        if (!source?.online || source.error) throw new Error("项目所属设备未连接");
        const sequence = ++navigationSequence.current;
        const stamp = navigationStamp();
        const target = await source.source.services.projectService!.prepareSession({ projectId });
        const latest = currentSnapshots.current.find((item) => item.source.key === sourceKey);
        if (
          sequence !== navigationSequence.current ||
          navigationStamp() !== stamp ||
          !latest?.online ||
          latest.error ||
          latest.source.services !== source.source.services
        )
          return;
        // 新目录先通过原注册表建立对应 logical session，不能改绑仍被其他页面使用的连接。
        const routed = await prepareProjectWorkspaceNavigation({
          source: source.source,
          workspacePath: target.workspacePath,
          workspaceIdentity: target.workspaceIdentity,
          platform,
          isCurrent: () =>
            sequence === navigationSequence.current &&
            navigationStamp() === stamp &&
            Boolean(
              currentSnapshots.current.find((item) => item.source.key === sourceKey)?.online &&
              !currentSnapshots.current.find((item) => item.source.key === sourceKey)?.error &&
              currentSnapshots.current.find((item) => item.source.key === sourceKey)?.source
                .services === source.source.services,
            ),
        });
        if (!routed || sequence !== navigationSequence.current || navigationStamp() !== stamp)
          return;
        onCreateTask({
          projectId,
          createSource: "project",
          targetWorkspace: {
            ...routed,
            remoteTarget: source.source.target,
          },
        });
      },
      findTask: (path, identity, taskId) => {
        const key = identity?.trim() || path;
        for (const { source, tree } of snapshots) {
          if (!identity?.trim() && source.key !== "local") continue;
          const task = tree.tasks.find(
            (item) =>
              item.taskId === taskId &&
              (item.workspaceIdentity?.trim() || item.workspacePath) === key,
          );
          if (task)
            return {
              source,
              task,
              project: tree.projects.find((item) => item.id === task.projectId),
            };
        }
        return undefined;
      },
      unreadCount: countUnreadTasksSinceBaseline(snapshots, unreadBaseline),
      unreadProjection: projectUnreadProjection(snapshots, unreadBaseline),
    }),
    [
      navigateWorkspace,
      navigationStamp,
      platform,
      prepareTaskService,
      projectedSnapshots,
      refresh,
      snapshots,
      unreadBaseline,
    ],
  );
  const editorSnapshot = editor
    ? snapshots.find((item) => item.source.key === editor.sourceKey)
    : undefined;
  return (
    <Context.Provider value={value}>
      <TaskRevealDirectoryContext.Provider value={taskRevealDirectory}>
        {children}
        {editor && editorSnapshot ? (
          <ProjectEditorDialog
            key={JSON.stringify(editor)}
            source={editorSnapshot.source}
            project={editorSnapshot.tree.projects.find((item) => item.id === editor.projectId)}
            online={editorSnapshot.online && !editorSnapshot.error}
            onClose={() => setEditor(null)}
            onSaved={async () => {
              await refresh(editor.sourceKey);
              await base.broadcastService.send({ channel: PROJECT_TREE_CHANGED, payload: null });
            }}
          />
        ) : null}
      </TaskRevealDirectoryContext.Provider>
    </Context.Provider>
  );
}

/** 多个入口共享根层投影，不在每个菜单或侧栏中重新创建查询所有者。 */
export function useProjectDirectory(): ProjectDirectoryView | null {
  return useContext(Context);
}
