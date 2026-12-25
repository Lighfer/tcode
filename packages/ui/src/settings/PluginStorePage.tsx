/* eslint-disable max-lines -- 插件商店容器统一编排列表/详情、市场源对话框、卸载确认、试用跳转与技能刷新收尾，集中维护保证交互一致。 */
import { PluginAddMenu } from "@/settings/PluginAddMenu.js";
import type { DraftPluginUiOpenRequest } from "@/plugin-ui/contract.js";
import { useMarketPluginUi } from "@/plugin-ui/adapters/useMarketPluginUi.js";
import { useMarketPluginUiListing } from "@/plugin-ui/adapters/useMarketPluginUiListing.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.js";
import { resolvePluginUiSurfaceTitle } from "@/plugin-ui/adapters/usePluginUiSurfaces.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Settings } from "lucide-react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { Button } from "@/components/ui/button.js";
import { toast } from "@/components/ui/toast.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { usePluginStoreOrder } from "@/hooks/usePluginStoreOrder.js";
import { useTCodeSessionService } from "@/hooks/useTCodeSessionService.js";
import { useScopedPluginManagementStore } from "@/store/pluginManagementStore.js";
import type { CreateTaskRequest } from "@/app-shell/types.js";
import { invalidateDeferredDraftSessionForSkillChange } from "@/lib/tcodeDraftSkillInvalidation.js";
import { refreshSharedSkillStoreForWorkspace } from "@/lib/skillStoreRefresh.js";
import {
  PluginDetailRow,
  PluginHookDetails,
  PluginWarningList,
} from "@/settings/InstalledPluginManagement.js";
import { AddMarketplaceSourceDialog } from "@/settings/AddMarketplaceSourceDialog.js";
import { PluginStoreListView, type PluginStoreSegment } from "@/settings/PluginStoreListView.js";
import {
  PluginStoreAdvancedSection,
  PluginStoreDetailView,
} from "@/settings/PluginStoreDetailView.js";
import { PluginStoreSourcesDialog } from "@/settings/PluginStoreSourcesDialog.js";
import type { PluginStoreActions } from "@/settings/PluginStoreCard.js";
import {
  buildStoreItems,
  canUpdatePluginItem,
  hasInstallableUpdate,
  isStoreItemInstallBlocked,
  resolveItemDisplayName,
  resolvePluginDisplayName,
  type StorePluginItem,
} from "@/settings/pluginStoreListing.js";
import { PluginUninstallConfirmDialog } from "@/settings/PluginUninstallConfirmDialog.js";
import { usePluginUninstall } from "@/settings/usePluginUninstall.js";
import { consumePluginStoreOpenTarget } from "@/lib/pluginStoreNavigation.js";
import { describeServiceFailure } from "@/lib/serviceFailureMessage.js";
import { SettingsBreadcrumbReporter } from "@/settings/SettingsHeaderBreadcrumb.js";
import {
  buildPluginStoreTryMention,
  buildPluginStoreTryPrompt,
} from "@/settings/pluginStoreTryPrompt.js";

interface PluginStorePageProps {
  isWebRemoteControl?: boolean;
  workspacePath?: string | null;
  workspaceIdentity?: string;
  onCreateTask?: (request?: CreateTaskRequest) => void;
  onManageInstalled: () => void;
  onOpenDraftUi?: (request: DraftPluginUiOpenRequest) => void;
}
type PluginStoreView = "store" | "detail";

export function PluginStorePage({
  isWebRemoteControl = false,
  workspacePath,
  workspaceIdentity,
  onCreateTask,
  onManageInstalled,
  onOpenDraftUi,
}: PluginStorePageProps) {
  const { intl, locale } = useTCodeIntl();
  // 插件操作失败时宿主返回底层英文原文（fetch failed、Plugin not found 等），展示前换成中文原因。
  const describeError = useCallback(
    (message: string) =>
      describeServiceFailure(message, (id, values) => intl.formatMessage({ id }, values)),
    [intl],
  );
  const { order: storeOrder, refresh: refreshStoreOrder } = usePluginStoreOrder();
  const { pluginManagementService, skillsService } = useServices();
  const pluginStore = useScopedPluginManagementStore(pluginManagementService);
  const pluginUi = useMarketPluginUi({ workspacePath, workspaceIdentity, onOpenDraftUi });
  const tcodeSessionService = useTCodeSessionService(
    workspacePath ?? undefined,
    undefined,
    workspaceIdentity,
  );
  const plugins = pluginStore((state) => state.plugins);
  const pluginDiagnostics = pluginStore((state) => state.diagnostics);
  const marketplaces = pluginStore((state) => state.marketplaces);
  const marketplaceAvailabilityKnown = pluginStore((state) => state.marketplaceAvailabilityKnown);
  const availablePlugins = pluginStore((state) => state.availablePlugins);
  const installedPlugins = pluginStore((state) => state.installedPlugins);
  const restorableBuiltins = pluginStore((state) => state.restorableBuiltins);
  const loading = pluginStore((state) => state.loading);
  const loadedWorkspacePath = pluginStore((state) => state.workspacePath);
  const loadedWorkspaceIdentity = pluginStore((state) => state.workspaceIdentity);
  const error = pluginStore((state) => state.error);
  const activeOperations = pluginStore((state) => state.activeOperations);
  const describeCache = pluginStore((state) => state.describeCache);
  const initialize = pluginStore((state) => state.initialize);
  const updateMarketplace = pluginStore((state) => state.updateMarketplace);
  const addMarketplace = pluginStore((state) => state.addMarketplace);
  const removeMarketplace = pluginStore((state) => state.removeMarketplace);
  const installPlugin = pluginStore((state) => state.installPlugin);
  const describePlugin = pluginStore((state) => state.describePlugin);
  const updatePlugin = pluginStore((state) => state.updatePlugin);
  const restoreBuiltin = pluginStore((state) => state.restoreBuiltin);
  const setEnabled = pluginStore((state) => state.setEnabled);
  const togglingPluginId = pluginStore((state) => state.togglingPluginId);
  const uiPluginIds = useMarketPluginUiListing({
    workspacePath,
    workspaceIdentity,
    enabled: Boolean(onOpenDraftUi),
    revision: JSON.stringify([
      plugins.map((plugin) => [plugin.id, plugin.enabled, plugin.packageStatus]),
      installedPlugins.map((plugin) => [plugin.id, plugin.version]),
    ]),
  });

  const [view, setView] = useState<PluginStoreView>("store");
  const [detailPluginId, setDetailPluginId] = useState<string | null>(null);
  const [segment, setSegment] = useState<PluginStoreSegment>("public");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [addSourceOpen, setAddSourceOpen] = useState(false);
  const [addMarketplaceError, setAddMarketplaceError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // 返回列表页时恢复进入详情前的滚动位置（设置页 main 容器滚动）。
  const storeScrollTopRef = useRef(0);
  const [initialNavigationTarget] = useState(() => consumePluginStoreOpenTarget());
  const initialNavigationTargetRef = useRef(initialNavigationTarget);
  useEffect(() => {
    if (initialNavigationTarget?.intent === "add-marketplace") setAddSourceOpen(true);
  }, [initialNavigationTarget]);

  const normalizedWorkspaceIdentity = workspaceIdentity?.trim() || null;

  useEffect(() => {
    if (!workspacePath) {
      return;
    }
    // Marketplace 只管理 Host User inventory；即使从 Workspace 当前窗口打开，也不能把
    // Workspace config 投影带入市场，否则会让项目配置看起来像安装 scope。
    void initialize({
      workspacePath,
      workspaceIdentity,
      configScope: "user",
      pluginService: pluginManagementService,
    });
  }, [initialize, pluginManagementService, workspaceIdentity, workspacePath]);

  const items = useMemo(
    () =>
      buildStoreItems({
        marketplaces,
        marketplaceAvailabilityKnown,
        availablePlugins,
        installedPlugins,
        plugins,
        restorableBuiltins,
      }),
    [
      availablePlugins,
      installedPlugins,
      marketplaceAvailabilityKnown,
      marketplaces,
      plugins,
      restorableBuiltins,
    ],
  );
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const detailItem = detailPluginId ? (itemById.get(detailPluginId) ?? null) : null;
  // 插件自身 warning 诊断（如声明的技能路径扫描为空）：详情高级区展示，避免静默失败。
  const detailPluginInfo = detailItem?.info;
  const detailPluginWarnings = detailPluginInfo
    ? pluginDiagnostics.filter(
        (diagnostic) =>
          diagnostic.pluginId === detailPluginInfo.id && diagnostic.severity === "warning",
      )
    : [];

  // 详情页数据补齐：无运行时信息的条目（未安装候选）按需 describe，拿组件清单 + manifest 回退字段。
  useEffect(() => {
    if (view !== "detail" || !detailItem || detailItem.info) return;
    void describePlugin(
      detailItem.id,
      detailItem.name,
      detailItem.marketplace,
      pluginManagementService,
    );
  }, [describePlugin, detailItem, pluginManagementService, view]);

  // 详情条目消失（卸载可恢复内置后 restorable 记录被移除等）时回到列表，避免空详情。
  useEffect(() => {
    if (view === "detail" && detailPluginId && !itemById.has(detailPluginId)) {
      setView("store");
      setDetailPluginId(null);
    }
  }, [detailPluginId, itemById, view]);

  const scrollContainer = (): HTMLElement | null => rootRef.current?.closest("main") ?? null;

  const openDetail = useCallback((pluginId: string) => {
    storeScrollTopRef.current =
      (rootRef.current?.closest("main") as HTMLElement | null)?.scrollTop ?? 0;
    setDetailPluginId(pluginId);
    setView("detail");
    requestAnimationFrame(() => {
      const main = rootRef.current?.closest("main");
      if (main) main.scrollTop = 0;
    });
  }, []);

  useEffect(() => {
    const target = initialNavigationTargetRef.current;
    if (
      !target?.pluginId ||
      loading ||
      loadedWorkspacePath !== workspacePath ||
      loadedWorkspaceIdentity !== normalizedWorkspaceIdentity
    ) {
      return;
    }
    initialNavigationTargetRef.current = null;
    if (itemById.has(target.pluginId)) {
      openDetail(target.pluginId);
      return;
    }
    // 刷新后候选仍不存在时保留 stable ID 搜索，让用户看到明确的空结果而不是错误详情。
    setView("store");
    setQuery(target.pluginId);
  }, [
    itemById,
    loadedWorkspaceIdentity,
    loadedWorkspacePath,
    loading,
    normalizedWorkspaceIdentity,
    openDetail,
    workspacePath,
  ]);

  const backToStore = useCallback(() => {
    setView("store");
    setDetailPluginId(null);
    requestAnimationFrame(() => {
      const main = scrollContainer();
      if (main) main.scrollTop = storeScrollTopRef.current;
    });
  }, []);

  // 顶栏刷新 = 个人来源的真网络更新：updateMarketplace(null) 重拉非官方市场 manifest。
  // 官方市场已改为本地 bundled，adapter 会跳过，不请求远端目录。
  const handleRefresh = async () => {
    void refreshStoreOrder(true);
    setRefreshing(true);
    try {
      await handleCheckForUpdates();
    } finally {
      setRefreshing(false);
    }
  };

  // 插件 package 变更（安装 / 卸载 / 更新）后统一收尾：失效草稿会话并刷新技能，
  // 避免会话里残留悬挂或旧版本能力。
  const refreshAfterPluginChange = useCallback(async () => {
    await invalidateDeferredDraftSessionForSkillChange({
      tcodeSessionService,
      workspacePath,
      workspaceIdentity: normalizedWorkspaceIdentity ?? undefined,
      reason: "settings-plugin-enabled",
    });
    await refreshSharedSkillStoreForWorkspace({
      workspacePath,
      workspaceIdentity: normalizedWorkspaceIdentity,
      skillsService,
    });
  }, [normalizedWorkspaceIdentity, skillsService, workspacePath, tcodeSessionService]);

  // 市场启停始终写入 User 全局配置；Workspace 覆盖只在插件管理页维护。
  const setPluginEnabledForUser = useCallback(
    async (pluginId: string, enabled: boolean) => {
      const succeeded = await setEnabled(pluginId, enabled, pluginManagementService, "user");
      if (succeeded) {
        await refreshAfterPluginChange();
      }
      return succeeded;
    },
    [pluginManagementService, refreshAfterPluginChange, setEnabled],
  );

  const handleSetEnabled = useCallback(
    async (pluginId: string, enabled: boolean) => {
      const pluginLabel = resolvePluginDisplayName(
        itemById.get(pluginId) ?? { name: pluginId },
        locale,
      );
      const succeeded = await setPluginEnabledForUser(pluginId, enabled);
      if (!succeeded) {
        toast(
          describeError(
            pluginStore.getState().error ??
              intl.formatMessage({ id: "settings.plugins.toggle.failed" }, { plugin: pluginLabel }),
          ),
          { variant: "warning" },
        );
        return;
      }
      toast(
        intl.formatMessage(
          {
            id: enabled ? "settings.plugins.toggle.enabled" : "settings.plugins.toggle.disabled",
          },
          { plugin: pluginLabel },
        ),
      );
    },
    [describeError, intl, itemById, locale, pluginStore, setPluginEnabledForUser],
  );

  const uninstall = usePluginUninstall({
    store: pluginStore,
    pluginService: pluginManagementService,
    installedPlugins,
    plugins,
    activeOperations,
    onAfterUninstall: async () => {
      await refreshAfterPluginChange();
    },
  });

  const handleInstall = useCallback(
    async (item: StorePluginItem) => {
      // 示例提示词对未安装条目也走这里：不兼容的版本同样拦截。
      if (isStoreItemInstallBlocked(item)) return;
      const succeeded = item.restorable
        ? await restoreBuiltin(item.id, pluginManagementService)
        : await installPlugin(item.name, item.marketplace, pluginManagementService, "user");
      if (!succeeded) return;
      // 安装/恢复会引入新技能与命令，与启停/卸载一样做一次收尾刷新。
      await refreshAfterPluginChange();
    },
    [installPlugin, pluginManagementService, refreshAfterPluginChange, restoreBuiltin],
  );

  const handleUpdatePlugin = useCallback(
    async (pluginId: string) => {
      if (!(await updatePlugin(pluginId, pluginManagementService))) return;
      // 升级会同时替换 Skill、Command 与 MCP 定义；旧入口只刷新商店列表，
      // 已预热的草稿 session 继续携带旧版本甚至空能力，导致“升级成功”后新会话仍不可用。
      await refreshAfterPluginChange();
    },
    [pluginManagementService, refreshAfterPluginChange, updatePlugin],
  );

  const handleCheckForUpdates = useCallback(async () => {
    const succeeded = await updateMarketplace(null, pluginManagementService);
    if (!succeeded) {
      const message = pluginStore.getState().error;
      if (message) {
        toast(describeError(message));
      }
      return;
    }
    const pendingCount = pluginStore
      .getState()
      .installedPlugins.filter(hasInstallableUpdate).length;
    if (pendingCount > 0) {
      toast(
        intl.formatMessage(
          { id: "settings.plugins.checkForUpdates.found" },
          { count: String(pendingCount) },
        ),
      );
      return;
    }
    toast(intl.formatMessage({ id: "settings.plugins.checkForUpdates.none" }));
  }, [describeError, intl, pluginManagementService, updateMarketplace]);

  const handleAddMarketplace = useCallback(
    async (source: string) => {
      const succeeded = await addMarketplace(source, pluginManagementService);
      // 添加市场源的错误要和提交入口同层展示；否则全局错误条会被 Dialog 遮罩压到下面。
      const failureMessage = pluginStore.getState().error;
      setAddMarketplaceError(succeeded || !failureMessage ? null : describeError(failureMessage));
      // 自定义市场不属于公开分段；添加成功后直接切到「个人」，让用户立刻看到刚加的来源。
      if (succeeded) setSegment("personal");
      return succeeded;
    },
    [addMarketplace, describeError, pluginManagementService],
  );

  const handleUsePrompt = useCallback(
    (item: StorePluginItem, prompt: string) => {
      // 未安装时点提示词先引导安装，不新建会话。
      if (!item.installed) {
        void handleInstall(item);
        return;
      }
      if (!workspacePath || !onCreateTask) {
        return;
      }
      // 原入口绕过 Root 的标准新建任务编排，只写 session store，
      // Settings 遮罩不会退出，composer remount 还可能覆盖预填。现在统一委托 Root，
      // 同时复用 @ Picker 的 canonical Plugin 链接，不新增第二套引用语义。
      onCreateTask({
        initialPrompt: buildPluginStoreTryPrompt({ item, locale, prompt }),
        initialPromptMention: buildPluginStoreTryMention({ item, locale }),
      });
    },
    [handleInstall, locale, onCreateTask, workspacePath],
  );

  const actions: PluginStoreActions = useMemo(
    () => ({
      onOpenDetail: openDetail,
      uiPluginIds,
      onSetEnabled: (pluginId, enabled) => void handleSetEnabled(pluginId, enabled),
      onOpenUi: onOpenDraftUi
        ? (item) =>
            void pluginUi.open(
              item.id,
              item.info?.enabled
                ? undefined
                : async () => {
                    const succeeded = await setPluginEnabledForUser(item.id, true);
                    if (!succeeded) {
                      const message = pluginStore.getState().error;
                      if (message) {
                        toast(describeError(message), { variant: "warning" });
                      }
                    }
                    return succeeded;
                  },
            )
        : undefined,
      onInstall: (item) => void handleInstall(item),
      onUninstall: uninstall.requestUninstall,
      onUpdate: (pluginId) => void handleUpdatePlugin(pluginId),
      activeOperations,
      togglingPluginId,
    }),
    [
      describeError,
      handleSetEnabled,
      handleInstall,
      handleUpdatePlugin,
      openDetail,
      activeOperations,
      uninstall.requestUninstall,
      uiPluginIds,
      onOpenDraftUi,
      pluginStore,
      pluginUi,
      setPluginEnabledForUser,
      togglingPluginId,
    ],
  );

  if (!workspacePath) {
    return (
      <div className="rounded-lg border border-border bg-card px-3 py-2 text-ui-base text-foreground-subtle">
        {intl.formatMessage({ id: "settings.plugins.noWorkspace" })}
      </div>
    );
  }

  const detailUpdatePending = canUpdatePluginItem(detailItem);

  return (
    <div ref={rootRef} className="space-y-5" data-testid="plugin-store-root" data-view={view}>
      <SettingsBreadcrumbReporter
        items={
          view === "detail" && detailItem
            ? [{ label: resolveItemDisplayName(detailItem, locale) }]
            : []
        }
        onSectionSelect={backToStore}
      />
      {view === "store" ? (
        <h1
          data-testid="plugin-store-title"
          className="text-2xl font-semibold tracking-tight text-foreground lg:text-3xl"
        >
          {intl.formatMessage({ id: "workspace.openPluginsSettings" })}
        </h1>
      ) : null}
      {view === "store" ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-0 flex-1 text-ui-base leading-6 text-foreground-subtle">
            {intl.formatMessage({ id: "settings.plugins.store.subtitle" })}
          </p>
          {/* 顶栏动作：刷新 / 市场源管理（齿轮）/ 新建市场源。 */}
          <div className="flex shrink-0 items-center gap-2">
            <ControlHintTooltip
              title={
                refreshing
                  ? intl.formatMessage({ id: "settings.plugins.refreshing" })
                  : intl.formatMessage({ id: "settings.plugins.refresh" })
              }
            >
              <Button
                type="button"
                data-testid="plugin-store-refresh"
                variant="outline"
                size="icon-lg"
                aria-label={
                  refreshing
                    ? intl.formatMessage({ id: "settings.plugins.refreshing" })
                    : intl.formatMessage({ id: "settings.plugins.refresh" })
                }
                onClick={() => void handleRefresh()}
                disabled={refreshing}
              >
                <RefreshCw
                  className={refreshing ? "size-3.5 animate-spin" : "size-3.5"}
                  aria-hidden="true"
                />
              </Button>
            </ControlHintTooltip>
            <ControlHintTooltip
              title={intl.formatMessage({ id: "settings.plugins.store.sources.title" })}
            >
              <Button
                type="button"
                data-testid="plugin-store-sources-open"
                variant="outline"
                size="icon-lg"
                aria-label={intl.formatMessage({ id: "settings.plugins.store.sources.title" })}
                onClick={() => setSourcesOpen(true)}
              >
                <Settings className="size-3.5" aria-hidden="true" />
              </Button>
            </ControlHintTooltip>
            <PluginAddMenu
              testId="plugin-store-create"
              isWebRemoteControl={isWebRemoteControl}
              onCreateTask={onCreateTask}
              onAddMarketplace={() => {
                setAddMarketplaceError(null);
                setAddSourceOpen(true);
              }}
            />
          </div>
        </div>
      ) : null}

      {/* 来源错误可能带连续长路径；允许断行，避免窄屏内容被错误文本撑宽。 */}
      {error && !addSourceOpen ? (
        <div
          className="break-words rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-ui-base text-destructive"
          data-testid="plugin-store-error"
        >
          {describeError(error)}
        </div>
      ) : null}

      {view === "detail" && detailItem ? (
        <PluginStoreDetailView
          item={detailItem}
          actions={actions}
          describeEntry={describeCache[detailItem.id]}
          onRetryDescribe={() =>
            void describePlugin(
              detailItem.id,
              detailItem.name,
              detailItem.marketplace,
              pluginManagementService,
              true,
            )
          }
          onUsePrompt={handleUsePrompt}
          advanced={
            detailItem.info ? (
              <div className="space-y-4">
                {detailUpdatePending ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-ui-base font-medium text-foreground">
                        {detailItem.installedMeta?.updateStatus === "update-available"
                          ? intl.formatMessage(
                              { id: "settings.plugins.detail.updateAvailable" },
                              { version: detailItem.installedMeta?.latestVersion ?? "" },
                            )
                          : intl.formatMessage({ id: "settings.plugins.detail.versionChanged" })}
                      </p>
                      <p className="text-ui-xs text-foreground-subtle">
                        {intl.formatMessage({
                          id: "settings.plugins.detail.updateNewSessionsNote",
                        })}
                      </p>
                    </div>
                    <Button
                      type="button"
                      data-testid="plugin-store-detail-update"
                      variant="outline"
                      size="sm"
                      disabled={activeOperations.some(
                        (operation) => operation.id === `plugin:update:${detailItem.id}`,
                      )}
                      onClick={() => void handleUpdatePlugin(detailItem.id)}
                    >
                      {intl.formatMessage({ id: "settings.plugins.detail.update" })}
                    </Button>
                  </div>
                ) : null}
                <PluginStoreAdvancedSection>
                  {detailPluginWarnings.length > 0 ? (
                    <div>
                      <div className="mb-2 text-ui-xs font-medium text-foreground">
                        {intl.formatMessage({ id: "settings.plugins.detail.warnings" })}
                      </div>
                      <PluginWarningList warnings={detailPluginWarnings} />
                    </div>
                  ) : null}
                  <PluginDetailRow
                    label={intl.formatMessage({ id: "settings.plugins.detail.rootPath" })}
                    value={detailItem.info.rootPath}
                  />
                  {(detailItem.info.hookDetails ?? []).length > 0 ? (
                    <PluginHookDetails hooks={detailItem.info.hookDetails ?? []} />
                  ) : null}
                </PluginStoreAdvancedSection>
              </div>
            ) : undefined
          }
        />
      ) : (
        <PluginStoreListView
          order={storeOrder}
          items={items}
          marketplaces={marketplaces}
          actions={actions}
          loading={
            loading ||
            activeOperations.some((operation) => operation.id.startsWith("marketplace:update:"))
          }
          query={query}
          onQueryChange={setQuery}
          segment={segment}
          onSegmentChange={setSegment}
          onOpenManage={onManageInstalled}
        />
      )}

      <Dialog
        open={pluginUi.surfaces.length > 1}
        onOpenChange={(open) => {
          if (!open) pluginUi.closeSelection();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {intl.formatMessage({ id: "settings.plugins.store.ui.select" })}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {pluginUi.surfaces.map((surface) => (
              <Button
                key={`${surface.pluginId}:${surface.id}`}
                variant="outline"
                className="justify-start"
                onClick={() => pluginUi.selectSurface(surface)}
              >
                {resolvePluginUiSurfaceTitle(surface.title, locale)}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <PluginUninstallConfirmDialog
        open={uninstall.pendingPlugin !== null}
        pluginName={
          uninstall.pendingPlugin
            ? resolvePluginDisplayName(
                itemById.get(uninstall.pendingPlugin.id) ?? {
                  name: uninstall.pendingPlugin.name,
                },
                locale,
              )
            : ""
        }
        pending={uninstall.uninstalling}
        onCancel={uninstall.cancelUninstall}
        onConfirm={() => void uninstall.confirmUninstall()}
      />
      <PluginStoreSourcesDialog
        open={sourcesOpen}
        onOpenChange={setSourcesOpen}
        marketplaces={marketplaces}
        onUpdateMarketplace={(marketplace) =>
          void updateMarketplace(marketplace, pluginManagementService)
        }
        onRemoveMarketplace={(marketplace) =>
          void removeMarketplace(marketplace, pluginManagementService)
        }
        activeOperations={activeOperations}
      />
      <AddMarketplaceSourceDialog
        open={addSourceOpen}
        onOpenChange={setAddSourceOpen}
        onAddMarketplace={handleAddMarketplace}
        activeOperations={activeOperations}
        error={addMarketplaceError}
      />
    </div>
  );
}
