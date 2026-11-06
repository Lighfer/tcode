/**
 * CUA 输入框常驻入口按钮的数据编排。
 *
 * 只做三件事：汇聚三路数据源、门控权限查询、把结果交给纯函数推导。
 * 判定规则本身全部在 lib/cuaComposerEntryState.ts，这里不复制任何一条分支。
 */
import { useCallback, useEffect, useMemo } from "react";
import { isPluginOperationBusy } from "@/settings/pluginUpdateOperations.js";
import { isRemoteWorkspaceIdentity, resolveComputerUsePluginId } from "@tcode/shared";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useServices } from "@/hooks/useServices.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useCuaPermissionStatus } from "@/hooks/useCuaPermissionStatus.js";
import {
  resolveCuaComposerEntryView,
  type CuaComposerEntryView,
} from "@/lib/cuaComposerEntryState.js";
import {
  supportsLocalMacCuaPermissionOnboarding,
  supportsLocalWindowsCuaEntry,
} from "@/lib/cuaPlatform.js";
import { setPendingSettingsSectionIntent } from "@/lib/settingsNavigation.js";
import { useScopedPluginManagementStore } from "@/store/pluginManagementStore.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { getVisibleTaskMetas, getWorkspaceState } from "@/store/tcodeSessionStoreSelectors.js";
import { useOptionalTabStore } from "@/store/TabStoreProvider.js";

/** 与 tcodeSessionStoreTaskSlice 的 isRunningStatus 同口径。 */
const RUNNING_TASK_STATUSES = new Set(["creating", "restoring", "streaming"]);

export interface UseCuaComposerEntryParams {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string | null;
  /** 手机 Web 远控壳；远控保护约束下不渲染本机 CUA 入口。 */
  isWebRemoteControl?: boolean;
  /** 当前 composer 的 v4 snapshot.control.canStop，作为运行态的低延迟权威。 */
  currentSessionBusy?: boolean;
}

export interface CuaComposerEntryController {
  view: CuaComposerEntryView;
  /** 点击按钮；仅在 view.clickAction === "open-settings" 时产生副作用。 */
  onActivate: () => void;
}

export function useCuaComposerEntry({
  workspacePath,
  workspaceIdentity,
  remoteSessionId,
  isWebRemoteControl = false,
  currentSessionBusy = false,
}: UseCuaComposerEntryParams): CuaComposerEntryController {
  const platform = usePlatform();
  const services = useServices();
  const pluginStore = useScopedPluginManagementStore(services.pluginManagementService);
  const { settings } = useSettings();
  const openSettingsTab = useOptionalTabStore((state) => state.openSettingsTab);

  const macLocalDesktop = supportsLocalMacCuaPermissionOnboarding(platform);
  const windowsLocalDesktop = supportsLocalWindowsCuaEntry(platform);
  const cuaPluginId = resolveComputerUsePluginId(windowsLocalDesktop ? "win32" : "darwin");
  // 与 ComputerUseSection 同口径的本地 workspace 判定：远程 workspace 的 CUA 会操作
  // 远端机器的屏幕，产品上不提供。
  const isLocalWorkspace =
    !isWebRemoteControl &&
    !remoteSessionId &&
    !(workspaceIdentity?.trim() && isRemoteWorkspaceIdentity(workspaceIdentity.trim()));

  // 默认隐藏：只有显式存过 false 才展示。
  // 用 !== false 而不是 === true，是因为 settings 未加载（null）或老用户缺该字段时都应按
  // 隐藏处理——若反过来默认展示，新用户会先闪一下按钮再消失，且后台白跑一轮权限查询。
  const hiddenBySettings = settings?.computerUseComposerEntryHidden !== false;

  const plugins = pluginStore((state) => state.plugins);
  const pluginToggling = pluginStore((state) =>
    isPluginOperationBusy(cuaPluginId, state.activeOperations),
  );
  const pluginStoreError = pluginStore((state) => state.error);
  // store.error 是插件面共享字段（marketplace/validate/load/任意插件 setEnabled
  // 失败都写）。只有失败操作的目标是 tcode-cua 时才映射为本按钮的错误态，
  // 归属由 store 的 lastFailedPluginId 记录。
  const lastFailedPluginId = pluginStore((state) => state.lastFailedPluginId);
  const initializePlugins = pluginStore((state) => state.initialize);
  const cuaPlugin = plugins.find((plugin) => plugin.id === cuaPluginId);
  const pluginEnabled = cuaPlugin?.enabled === true;

  const pluginManagementService = services.pluginManagementService;
  const platformSupported = (macLocalDesktop || windowsLocalDesktop) && isLocalWorkspace;
  // 每个入口持有自己的投影；同服务/身份的在途IO仍由既有加载器合并。
  useEffect(() => {
    if (!platformSupported || hiddenBySettings || !workspacePath || !pluginManagementService) {
      return;
    }
    void initializePlugins({
      workspacePath,
      ...(workspaceIdentity ? { workspaceIdentity } : {}),
      pluginService: pluginManagementService,
    });
  }, [
    hiddenBySettings,
    initializePlugins,
    platformSupported,
    pluginManagementService,
    workspaceIdentity,
    workspacePath,
  ]);

  // 输入框入口不承载状态展示（无色点、固定跳设置页），因此**完全不再查询权限**——权限查询
  // 会按需启动 Helper（getStatus 拉起链），挂载即查等于「打开 app 就启动 Helper」，违背懒
  // 启动语义。哪怕加上「按钮可见 + mac + 插件已启用」的门禁也不改变这一点：用户开了插件不
  // 等于此刻要付 Helper 启动的代价。权限真值只在两处读：设置页（打开时查询）与显式授权流。
  // permissionStatus 恒为 null；resolveUiState 把 null 归入 idle 中性态（非 error）。
  const { status: permissionStatus } = useCuaPermissionStatus(null, workspaceIdentity);

  // 保留原workspace运行态输入，沿现有identity→path规则读取；当前导航入口不据此禁用点击。
  const workspaceSessionBusy = useTCodeSessionStore((state) => {
    const workspaceState = getWorkspaceState(state, workspacePath, workspaceIdentity);
    const runtimeBusy = Object.values(workspaceState.taskRuntimeByTaskId ?? {}).some(
      (runtime) =>
        RUNNING_TASK_STATUSES.has(runtime.status) || Boolean(runtime.activeInputId?.trim()),
    );
    if (runtimeBusy) return true;
    // Runtime短暂回到ready时任务索引仍可能记录running；兼容输入保留两路原事实，不改变维护权限。
    return getVisibleTaskMetas(workspaceState).some((task) => task.status === "running");
  });
  // 当前pane与workspace运行态合并后仍仅是投影输入，不在UI建立新的维护锁。
  const sessionBusy = currentSessionBusy || workspaceSessionBusy;

  const view = useMemo(
    () =>
      resolveCuaComposerEntryView({
        macLocalDesktop: macLocalDesktop && isLocalWorkspace,
        windowsLocalDesktop: windowsLocalDesktop && isLocalWorkspace,
        hiddenBySettings,
        permissionServiceAvailable: Boolean(services.cuaPermissionService),
        pluginEnabled,
        pluginToggling,
        pluginError: Boolean(pluginStoreError) && lastFailedPluginId === cuaPluginId,
        permissionStatus: permissionStatus ?? null,
        sessionBusy,
      }),
    [
      cuaPlugin,
      cuaPluginId,
      hiddenBySettings,
      lastFailedPluginId,
      isLocalWorkspace,
      macLocalDesktop,
      permissionStatus,
      pluginEnabled,
      pluginStoreError,
      sessionBusy,
      services.cuaPermissionService,
      pluginToggling,
      windowsLocalDesktop,
    ],
  );

  const onActivate = useCallback(() => {
    if (!view.visible || view.clickAction !== "open-settings") return;
    setPendingSettingsSectionIntent("computerUse");
    openSettingsTab();
  }, [openSettingsTab, view]);

  return { view, onActivate };
}
