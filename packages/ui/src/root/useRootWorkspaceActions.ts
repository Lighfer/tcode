/* eslint-disable max-lines -- Root workspace action hook 集中编排项目、远程和 conversation 入口；合并期保持动作边界完整，后续按领域拆分。 */
import { useCallback, useEffect, useState } from "react";
import {
  DesktopCommandIds,
  type AppSettings,
  type IPlatformService,
  type RemoteTarget,
  type TCodeTaskClientMode,
} from "@tcode/shared";
import type { IServiceAccessor } from "@tcode/services";
import type { CreateTaskRequest } from "@/app-shell/types.js";
import type { UserInfo } from "@/lib/userInfo.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { toast } from "@/components/ui/toast.js";
import { reportAppTelemetryEvent } from "@/lib/appTelemetry.js";
import { isRendererReloadNavigation } from "@/lib/rendererNavigation.js";
import { parseWslUncWorkspacePath } from "@/lib/wslUncWorkspace.js";
import { logger } from "@/logger.js";
import { ensureTaskNavigationWorkspace } from "@/app-shell/taskNavigationWorkspace.js";
import { resolveInheritedLocalProjectId } from "@/root/inheritedProject.js";
import { openFolderFromWorkspaceEntry } from "@/root/openWorkspaceFolderEntry.js";
import { admitWorkspaceProject } from "@/root/workspaceProjectAdmission.js";
import { useConversationWorkspaceActions } from "@/root/useConversationWorkspaceActions.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { notifyTaskNavigationCommitted } from "@/store/tcodeSessionStoreNavigation.js";
import { isWorkspaceReadOnly, type TabStore, type TabStoreState } from "@/store/tabStore.js";
import type { RootProps } from "@/root/types.js";
import {
  hadPersistedPaneLayoutAtModuleLoad,
  INITIAL_PANE_LAYOUT,
  usePaneLayoutStore,
} from "@/v4/paneLayoutStore.js";
import { resolveWorkbenchNewTaskTarget } from "@/v4/workbenchNewTaskTarget.js";
import type { WorkbenchNewTaskTarget } from "@/v4/workbenchNewTaskTarget.js";
import { useWorkbenchGroupStore } from "@/v4/workbenchGroupStore.js";
import { persistV4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
import {
  useProjectDirectory,
  resolveProjectDraftScope,
  useInitialProjectDraft,
} from "@/project-sidebar/index.js";

export interface OpenRemoteConnectionPreference {
  preferredKind?: RemoteTarget["kind"];
  preferredWslDistro?: string;
}

/** 新任务落点：identity 缺省一律归一化为 null，供只读校验、focus/addTab 统一消费。 */
export interface NewTaskTargetResolution {
  workspacePath: string;
  workspaceIdentity: string | null;
  remoteSessionId?: string;
  remoteTarget?: RemoteTarget;
}

/**
 * 解析新任务落点：请求显式带 targetWorkspace 时（跨项目发起已保存工作流）直接采用它，不再询问 workbench 焦点；
 * 否则惰性回退到 resolveWorkbenchNewTaskTarget。identity 缺省归一化为 null。
 */
export function resolveNewTaskTargetFromRequest(
  request: CreateTaskRequest | undefined,
  resolveFallback: () => WorkbenchNewTaskTarget | null,
): NewTaskTargetResolution | null {
  const targetWorkspace =
    typeof request === "string" || !request ? undefined : request.targetWorkspace;
  if (targetWorkspace) {
    return {
      workspacePath: targetWorkspace.workspacePath,
      workspaceIdentity: targetWorkspace.workspaceIdentity ?? null,
      ...(targetWorkspace.remoteSessionId
        ? { remoteSessionId: targetWorkspace.remoteSessionId }
        : {}),
      ...(targetWorkspace.remoteTarget ? { remoteTarget: targetWorkspace.remoteTarget } : {}),
    };
  }
  const fallback = resolveFallback();
  if (!fallback) {
    return null;
  }
  return {
    workspacePath: fallback.workspacePath,
    workspaceIdentity: fallback.workspaceIdentity ?? null,
  };
}

export function useRootWorkspaceActions({
  intl,
  platform,
  services,
  tabStoreApi,
  addTab,
  activeWorkspacePath,
  activeWorkspaceIdentity,
  supportsSettings,
  allowOpenWorkspace,
  preferDirectoryBrowser,
  openDirectoryBrowser,
  refreshProviderState,
  setUser,
  onLoggedOut,
  userId,
  onOpenRemoteConnection,
  workbenchGroupClientMode = "desktop-continuous",
}: {
  intl: ReturnType<typeof import("@/i18n/IntlProvider.js").useTCodeIntl>["intl"];
  platform: IPlatformService;
  services: IServiceAccessor;
  tabStoreApi: TabStore;
  addTab: TabStoreState["addTab"];
  activeWorkspacePath: string | null;
  activeWorkspaceIdentity: string | null;
  supportsSettings: boolean;
  allowOpenWorkspace: NonNullable<RootProps["allowOpenWorkspace"]>;
  preferDirectoryBrowser: boolean;
  openDirectoryBrowser?: () => void;
  refreshProviderState: () => Promise<void>;
  updateAppSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setUser: (user: UserInfo | null) => void;
  onLoggedOut?: () => void;
  userId?: string;
  onOpenRemoteConnection?: (preference?: OpenRemoteConnectionPreference) => void;
  workbenchGroupClientMode?: TCodeTaskClientMode;
}) {
  const [workspaceActionError, setWorkspaceActionError] = useState<string | null>(null);
  const projectDirectory = useProjectDirectory();
  const requestConfirmation = useConfirmDialog();
  const {
    handleSelectConversationWorkspace,
    handleResolveConversationWorkspace,
    handleEnsureConversationWorkspace,
    handleCreateConversationTask,
  } = useConversationWorkspaceActions({
    services,
    addTab,
    setWorkspaceActionError,
  });

  useEffect(() => {
    useWorkbenchGroupStore.getState().configureClientMode(workbenchGroupClientMode);
    if (workbenchGroupClientMode === "desktop-continuous" && !isRendererReloadNavigation()) {
      // group/pane 是 renderer-local 持久化 UI 状态。app 冷启动如果直接
      // 激活它们，即使 activeTaskId=null 也会把历史 session 显示出来，违背启动草稿语义。
      // renderer reload 则保留恢复资格，用于输出中刷新续流。
      const workbenchState = useWorkbenchGroupStore.getState();
      const activeGroup = workbenchState.activeGroupId
        ? workbenchState.groups[workbenchState.activeGroupId]
        : null;
      const activeGroupWasRestored = Boolean(
        activeGroup &&
        [activeGroup.primaryBinding, ...Object.values(activeGroup.panes)].some(
          (binding) => binding.restoredUnvalidated,
        ),
      );
      if (activeGroupWasRestored) {
        workbenchState.deactivateActiveGroup();
      }
      if (hadPersistedPaneLayoutAtModuleLoad()) {
        usePaneLayoutStore.getState().resetToPrimaryPane();
      }
    }
  }, [workbenchGroupClientMode]);

  const startDraftInWorkspace = useCallback(
    (workspacePath: string, workspaceIdentity?: string, projectId?: string | null) => {
      if (workbenchGroupClientMode === "desktop-continuous") {
        useWorkbenchGroupStore.getState().deactivateActiveGroup();
        usePaneLayoutStore.getState().resetToPrimaryPane();
      }
      useTCodeSessionStore
        .getState()
        .startDraft(workspacePath, undefined, workspaceIdentity, { projectId });
    },
    [workbenchGroupClientMode],
  );

  const startNewTaskFromActiveWorkspace = useCallback(
    function startNewTask(source: string, request?: CreateTaskRequest) {
      const state = tabStoreApi.getState();
      const {
        activeWorkspacePath: currentActiveWorkspacePath,
        activeWorkspaceIdentity: currentActiveWorkspaceIdentity,
        activateTabByPath: focusWorkspace,
      } = state;
      const workbenchGroupState = useWorkbenchGroupStore.getState();
      const activeGroup =
        workbenchGroupClientMode === "desktop-continuous" && workbenchGroupState.activeGroupId
          ? (workbenchGroupState.groups[workbenchGroupState.activeGroupId] ?? null)
          : null;
      // 跨项目发起已保存工作流时，新任务必须落在工作流归属项目，而非活动项目
      // request 显式带 targetWorkspace 时采用它，
      // 否则惰性回退到 workbench 焦点解析，无 target 时行为与旧版逐字节一致。
      const newTaskTarget = resolveNewTaskTargetFromRequest(request, () =>
        resolveWorkbenchNewTaskTarget({
          activeWorkspacePath: currentActiveWorkspacePath,
          activeWorkspaceIdentity: currentActiveWorkspaceIdentity,
          activeGroup,
          // remote 虽然不显示 paneLayout，但 renderer 里可能仍有 desktop
          // focused secondary；新任务必须按可见 shell workspace 定位，不能消费隐藏 pane。
          paneLayout:
            workbenchGroupClientMode === "desktop-continuous"
              ? usePaneLayoutStore.getState()
              : INITIAL_PANE_LAYOUT,
        }),
      );

      if (
        typeof request === "object" &&
        request.expectedWorkspaceKey &&
        request.expectedWorkspaceKey !==
          (newTaskTarget?.workspaceIdentity?.trim() || newTaskTarget?.workspacePath)
      ) {
        return;
      }
      if (!newTaskTarget) {
        logger.error(`[Root] ${source} failed: no active workspace`);
        setWorkspaceActionError(intl.formatMessage({ id: "workspace.noActiveForNewTask" }));
        return;
      }

      const previousWorkspace = useTCodeSessionStore
        .getState()
        .getWorkspaceState(
          newTaskTarget.workspacePath,
          newTaskTarget.workspaceIdentity ?? undefined,
        );
      const previousTask = previousWorkspace.activeTaskId
        ? projectDirectory?.findTask(
            newTaskTarget.workspacePath,
            newTaskTarget.workspaceIdentity ?? undefined,
            previousWorkspace.activeTaskId,
          )
        : undefined;
      let projectId =
        typeof request === "object" && Object.hasOwn(request, "projectId")
          ? (request.projectId ?? null)
          : previousTask
            ? previousTask.task.projectId
            : previousWorkspace.draftProjectId;
      if (
        !(typeof request === "object" && Object.hasOwn(request, "projectId")) &&
        !newTaskTarget.workspaceIdentity &&
        !newTaskTarget.remoteSessionId &&
        !newTaskTarget.remoteTarget
      ) {
        // 软删除保留历史project_id；新草稿不能隐式继承已移除的本地容器。
        projectId = resolveInheritedLocalProjectId(
          projectId,
          projectDirectory?.snapshots.find((snapshot) => snapshot.source.key === "local"),
        );
      }
      const suppliedPreparedTarget =
        typeof request === "object" && request.projectId !== undefined && request.targetWorkspace;
      const projectSource = projectId
        ? projectDirectory?.snapshots.find((snapshot) =>
            snapshot.tree.projects.some((project) => project.id === projectId),
          )
        : undefined;
      const project = projectSource?.tree.projects.find((item) => item.id === projectId);
      const primary = project?.roots.find((root) => root.isPrimary)?.rootPath;
      if (
        projectId &&
        projectDirectory &&
        !suppliedPreparedTarget &&
        (primary !== newTaskTarget.workspacePath || project?.primaryRootStatus !== "available")
      ) {
        if (!projectSource) {
          setWorkspaceActionError(intl.formatMessage({ id: "project.actionFailed" }));
          return;
        }
        // 从历史任务新建时，执行 cwd 仍属于历史任务；新任务必须重新准备项目当前主目录。
        const frozenRequest =
          typeof request === "object" ? structuredClone(request) : { provider: request };
        void projectDirectory
          .openProjectDraft(projectSource.source.key, projectId, (prepared) => {
            if (typeof prepared === "object")
              startNewTask(source, {
                ...prepared,
                ...frozenRequest,
                projectId,
                targetWorkspace: prepared.targetWorkspace,
              });
          })
          .catch(() =>
            setWorkspaceActionError(intl.formatMessage({ id: "project.primaryMissing" })),
          );
        return;
      }

      // 仅禁用按钮无法覆盖桌面菜单和快捷键；启动期失效 workspace
      // 必须在动作边界再次校验，避免历史只读页被隐式切回可发送草稿态。
      if (
        isWorkspaceReadOnly(
          state,
          newTaskTarget.workspacePath,
          newTaskTarget.workspaceIdentity ?? undefined,
        )
      ) {
        return;
      }

      const targetOptions = {
        ...(newTaskTarget.workspaceIdentity
          ? { workspaceIdentity: newTaskTarget.workspaceIdentity }
          : {}),
        ...(newTaskTarget.remoteSessionId
          ? { remoteSessionId: newTaskTarget.remoteSessionId }
          : {}),
        ...(newTaskTarget.remoteTarget ? { remoteTarget: newTaskTarget.remoteTarget } : {}),
      };
      if (!focusWorkspace(newTaskTarget.workspacePath, targetOptions)) {
        addTab(newTaskTarget.workspacePath, targetOptions);
      }

      setWorkspaceActionError(null);
      const provider = typeof request === "string" ? request : request?.provider;
      const groupedDraftPlacement =
        typeof request === "string" ? undefined : request?.groupedDraftPlacement;
      const rawInitialPrompt = typeof request === "string" ? undefined : request?.initialPrompt;
      // Skill mention 后的尾空格决定光标落在 chip 之后；直接 trim 后再保存
      // 会把结构化 mention 的可编辑间隔吞掉。这里只用 trim 判空，非空草稿保留调用方原文。
      const initialPrompt = rawInitialPrompt?.trim() ? rawInitialPrompt : undefined;
      const initialPromptMention =
        typeof request === "string" ? undefined : request?.initialPromptMention;
      logger.info(`[Root] ${source}:`, newTaskTarget.workspacePath, provider ?? "default-provider");
      // Cmd/Ctrl+N 是创建新的单 panel 草稿，不是在当前 workbench
      // group / paneLayout 中继续拆一个 draft；目标 workspace 取 focused pane。
      useWorkbenchGroupStore.getState().deactivateActiveGroup();
      usePaneLayoutStore.getState().resetToPrimaryPane();
      useTCodeSessionStore
        .getState()
        .startDraft(
          newTaskTarget.workspacePath,
          provider,
          newTaskTarget.workspaceIdentity ?? undefined,
          {
            projectId,
            groupedDraftPlacement,
            createSource: typeof request === "string" ? undefined : request?.createSource,
          },
        );
      if (initialPrompt) {
        // insert request 被首个 composer 消费后会清空；如果随后因 pane/config
        // 切换 remount，新 composer 会从空的 __draft__ 恢复并覆盖预填。先写草稿事实源，
        // 再发即时插入请求：当前 composer 立即可见，后续 remount 也恢复同一文本。
        persistV4ComposerDraft(
          newTaskTarget.workspacePath,
          newTaskTarget.workspaceIdentity ?? undefined,
          resolveProjectDraftScope(projectId),
          {
            text: initialPrompt,
            ...(initialPromptMention ? { mention: initialPromptMention } : {}),
          },
        );
        useTCodeSessionStore
          .getState()
          .requestComposerTextInsert(
            newTaskTarget.workspacePath,
            initialPrompt,
            newTaskTarget.workspaceIdentity ?? undefined,
            initialPromptMention,
            undefined,
            resolveProjectDraftScope(projectId),
          );
      }
    },
    [addTab, intl, projectDirectory, tabStoreApi, workbenchGroupClientMode],
  );

  useInitialProjectDraft(activeWorkspacePath, activeWorkspaceIdentity, (request) =>
    startNewTaskFromActiveWorkspace("initial project draft", request),
  );

  const handleLogout = useCallback(async () => {
    let runningAgentSessionCount: number | null = null;
    try {
      const sessionActivity = await platform.getDesktopSessionActivity?.();
      runningAgentSessionCount =
        typeof sessionActivity?.runningAgentSessionCount === "number"
          ? sessionActivity.runningAgentSessionCount
          : null;
    } catch (error) {
      logger.warn("[Root] 查询桌面运行中会话数量失败，使用保守退出登录文案", { error });
    }

    const confirmed = await requestConfirmation({
      title: intl.formatMessage({ id: "logout.confirm.title" }),
      description:
        runningAgentSessionCount !== null && runningAgentSessionCount > 0
          ? intl.formatMessage(
              { id: "logout.confirm.descriptionWithRunningSessions" },
              { count: String(runningAgentSessionCount) },
            )
          : intl.formatMessage({ id: "logout.confirm.descriptionDefault" }),
      confirmLabel: intl.formatMessage({ id: "logout.confirm.ok" }),
      cancelLabel: intl.formatMessage({ id: "logout.confirm.cancel" }),
    });
    if (!confirmed) {
      return;
    }

    // Bug 原因：telemetry 是辅助链路；等待网络重试会延迟退出登录，甚至在旧的无超时实现里
    // 无限阻塞主流程。这里只调度事件，Main 侧负责有界重试与退出 drain。
    void reportAppTelemetryEvent(
      platform,
      {
        elementName: "app_user_logout",
        eventRegion: "app_profile",
        eventType: "ck",
        eventExtraDetail: {},
        userId,
      },
      "Root",
    );
    setUser(null);
    onLoggedOut?.();
    await refreshProviderState();
    await platform.executeDesktopCommand(DesktopCommandIds.RelaunchApp);
  }, [
    intl,
    requestConfirmation,
    refreshProviderState,
    onLoggedOut,
    platform,
    services.modelSelectionService,
    setUser,
    userId,
  ]);

  /**
   * 按目录打开工作区：接纳项目（按目录查找或新建）、打开 tab 并建立该项目的草稿。
   *
   * @param path 本地目录的绝对路径。
   * @param activateOtherWindow 目录已在其他窗口打开时是否转而激活那个窗口。
   * 其他窗口转发来的聚焦通知必须传 false：目标窗口在本窗口完成接纳，
   * 不能再向外转发，否则两个窗口会互相激活。
   */
  const handleSelectProject = useCallback(
    async (path: string, activateOtherWindow = true) => {
      logger.info("[Root] handleSelectProject called with path:", path);
      try {
        const wslUncWorkspace = parseWslUncWorkspacePath(path);
        if (wslUncWorkspace && onOpenRemoteConnection) {
          const shouldOpenWslConnection = await requestConfirmation({
            title: intl.formatMessage({ id: "workspace.wslUncPrompt.title" }),
            description: intl.formatMessage(
              { id: "workspace.wslUncPrompt.description" },
              {
                path,
              },
            ),
            confirmLabel: intl.formatMessage({ id: "workspace.wslUncPrompt.openWsl" }),
            cancelLabel: intl.formatMessage({ id: "workspace.wslUncPrompt.continuePath" }),
          });
          if (shouldOpenWslConnection) {
            logger.info("[Root] 用户选择通过 WSL 远程连接打开 UNC 工作区", {
              distro: wslUncWorkspace.distro,
              path,
            });
            onOpenRemoteConnection({
              preferredKind: "wsl",
              preferredWslDistro: wslUncWorkspace.distro,
            });
            return;
          }
        }

        // 桌面端：检查是否已有其他窗口打开了该目录，如果是则激活该窗口对应 tab
        const result = activateOtherWindow
          ? await platform.activateOrSetWorkspace(path)
          : { activated: false };
        if (result.activated) {
          logger.info("[Root] 目录已在其他窗口打开，已激活该窗口对应 tab，跳过重复打开");
          return;
        }

        // 查找与新建交给Host的单一写事务，多窗口同时打开同目录不能先读后写重复创建。
        // 共享root歧义时仍打开目录，但保持任务未归类，不擅选已有项目。
        const projectId = await admitWorkspaceProject(services.projectService, path);
        if (services.projectService) {
          await projectDirectory?.refresh("local");
        }
        // 新增 tab（如果已在本窗口打开则激活它）
        addTab(path);
        // 打开 workspace 是 workspace-only 意图，不是“继续上次会话”。
        // 即使命中已存在 tab，也必须清掉该 workspace 的 activeTaskId 并回到单 pane 草稿。
        startDraftInWorkspace(path, undefined, projectId);
        setWorkspaceActionError(null);

        // 更新最近项目列表
        if (supportsSettings) {
          // 远程窗口的 host 不提供 settingService，之前这里仍然会更新 recentProjects，
          // 导致 SSH 场景在打开项目后再次命中不存在的 setting channel。
          // 只有本地窗口才维护最近项目，远程窗口只负责打开当前 workspace。
          logger.info("[Root] calling settingService.get()...");
          const settings = await services.settingService.get();
          const updated = [
            path,
            ...settings.recentProjects.filter((projectPath) => projectPath !== path),
          ].slice(0, 10);
          await services.settingService.update({ recentProjects: updated });
          // Dock/Jump List 的系统最近文档入口已经下线，这里只保留应用内 recentProjects，
          // 避免系统最近项和项目选择页列表重复维护，造成两个入口内容漂移。
          logger.info("[Root] settingService.update() done");
        }
      } catch (err) {
        logger.error("[Root] handleSelectProject error:", err);
      }
    },
    [
      addTab,
      intl,
      onOpenRemoteConnection,
      platform,
      requestConfirmation,
      services.settingService,
      services.projectService,
      projectDirectory,
      startDraftInWorkspace,
      supportsSettings,
    ],
  );

  const handleOpenWorkspace = useCallback(() => {
    if (!allowOpenWorkspace) {
      // Web 远程控制当前只保证“进入 desktop 已打开的 workspace”。
      // 之前这里继续放开“打开工作区”，用户会被带进打开工作区中间页，
      // 但后续的新工作区/新会话链路并没有在 Web 远程控制模式里补齐，看起来就像页面一直卡住。
      // 这里直接拦掉入口，避免把用户带进半支持状态。
      logger.info("[Root] 当前模式不支持打开其他工作区，已忽略请求");
      return;
    }
    setWorkspaceActionError(null);

    if (preferDirectoryBrowser) {
      void openFolderFromWorkspaceEntry({
        preferDirectoryBrowser,
        openDirectoryBrowser,
        selectDirectory: () => platform.selectDirectory(),
        onSelectProject: (path) => {
          void handleSelectProject(path);
        },
      });
      return;
    }

    // 打开工作区中间页作为“新标签页”会在启动空态、Cmd/Ctrl+O
    // 和菜单打开工作区时抢占整页。现在打开工作区只保留为动作：本地优先直接弹系统目录选择，
    // 不再进入中间页面；不支持系统目录选择的壳层由启动兜底负责创建默认 workspace。
    if (!supportsSettings) {
      void handleEnsureConversationWorkspace().catch((error) => {
        logger.error("[Root] 创建对话 workspace 失败", { error });
      });
      return;
    }

    void openFolderFromWorkspaceEntry({
      selectDirectory: () => platform.selectDirectory(),
      onSelectProject: (path) => {
        void handleSelectProject(path);
      },
    });
  }, [
    allowOpenWorkspace,
    handleEnsureConversationWorkspace,
    handleSelectProject,
    openDirectoryBrowser,
    platform,
    preferDirectoryBrowser,
    supportsSettings,
  ]);

  const handleOpenFolderFromWorkspaceMenu = useCallback(() => {
    if (!allowOpenWorkspace) {
      logger.info("[Root] 当前模式不支持从空态菜单打开文件夹，已忽略请求");
      return;
    }

    // 空态 workspace 菜单的 Open folder 需要复用根级打开工作区动作。
    // 因此这里调用同一个入口函数，只把 Root 里的 selectDirectory 与项目选择回调注入进去。
    if (preferDirectoryBrowser) {
      void openFolderFromWorkspaceEntry({
        preferDirectoryBrowser,
        openDirectoryBrowser,
        selectDirectory: () => platform.selectDirectory(),
        onSelectProject: (path) => {
          void handleSelectProject(path);
        },
      });
      return;
    }

    if (!supportsSettings) {
      void handleEnsureConversationWorkspace().catch((error) => {
        logger.error("[Root] 从空态菜单创建对话 workspace 失败", { error });
      });
      return;
    }

    void openFolderFromWorkspaceEntry({
      selectDirectory: () => platform.selectDirectory(),
      onSelectProject: (path) => {
        void handleSelectProject(path);
      },
    });
  }, [
    allowOpenWorkspace,
    handleEnsureConversationWorkspace,
    handleSelectProject,
    openDirectoryBrowser,
    platform,
    preferDirectoryBrowser,
    supportsSettings,
  ]);

  const handleCreateScratchWorkspace = useCallback(
    async (name: string) => {
      if (!allowOpenWorkspace) {
        logger.info("[Root] 当前模式不支持从空态菜单创建工作区，已忽略请求");
        return null;
      }

      const result = await services.fileService.createScratchWorkspace({ name });
      await handleSelectProject(result.path);
      return result.path;
    },
    [allowOpenWorkspace, handleSelectProject, services.fileService],
  );

  const handleCreateTask = useCallback(
    (request?: CreateTaskRequest) => {
      startNewTaskFromActiveWorkspace("sidebar new task", request);
    },
    [startNewTaskFromActiveWorkspace],
  );

  const handleBackFromSettings = useCallback(() => {
    if (!activeWorkspacePath) {
      return;
    }

    // 设置页返回最近 workspace 时不能只按 path 激活。
    // 同一路径可能存在不同远端身份，丢掉 activeWorkspaceIdentity 会把远程工作区切到 path-only 桶。
    tabStoreApi
      .getState()
      .activateTabByPath(
        activeWorkspacePath,
        activeWorkspaceIdentity ? { workspaceIdentity: activeWorkspaceIdentity } : undefined,
      );
  }, [activeWorkspaceIdentity, activeWorkspacePath, tabStoreApi]);

  // 设置页（分享管理）跳到指定会话：与自动化「打开会话」共用 workspace 解析，
  // 远程 tab 未打开时 fail-closed，不凭 identity 伪造远程 tab。
  const handleOpenTaskFromSettings = useCallback(
    (target: { workspacePath: string; workspaceIdentity?: string; taskId: string }) => {
      const workspaceResult = ensureTaskNavigationWorkspace({
        workspacePath: target.workspacePath,
        workspaceIdentity: target.workspaceIdentity,
        activateTabByPath: (workspacePath, options) =>
          tabStoreApi.getState().activateTabByPath(workspacePath, options),
        addLocalWorkspaceTab: (workspacePath) => addTab(workspacePath),
      });
      if (!workspaceResult.accepted) {
        logger.warn("[Root] open task from settings rejected", {
          reason: workspaceResult.reason,
        });
        toast(intl.formatMessage({ id: "automations.runs.openSessionFailed" }));
        return;
      }
      useTCodeSessionStore
        .getState()
        .setActiveTaskId(target.workspacePath, target.taskId, target.workspaceIdentity);
      notifyTaskNavigationCommitted(target);
    },
    [addTab, intl, tabStoreApi],
  );

  return {
    workspaceActionError,
    setWorkspaceActionError,
    startDraftInWorkspace,
    startNewTaskFromActiveWorkspace,
    handleLogout,
    handleSelectProject,
    handleSelectConversationWorkspace,
    handleResolveConversationWorkspace,
    handleEnsureConversationWorkspace,
    handleCreateConversationTask,
    handleOpenWorkspace,
    handleOpenFolderFromWorkspaceMenu,
    handleCreateScratchWorkspace,
    handleCreateTask,
    handleBackFromSettings,
    handleOpenTaskFromSettings,
  };
}
