import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { DesignChipTarget } from "@/browser-use/useBrowserDesignChipReconciler.js";
import { toast } from "@/components/ui/toast.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useWorkspaceServicesResolution } from "@/hooks/useWorkspaceServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { requestPluginStoreOpen } from "@/lib/pluginStoreNavigation.js";
import { logger } from "@/logger.js";
import { useScopedPluginManagementStore } from "@/store/pluginManagementStore.js";

const DESIGN_PLUGIN_ID = "design@tcode-plugins-official";

/** 校验并按需引导安装内置 Design 插件，避免点选元素功能在未启用插件时静默失效。 */
export function useBrowserDesignPluginAccess({
  chipTarget,
  isVisible,
  pageKey,
  probeEnabled,
  remoteSessionId,
  workspaceIdentity,
  onEnableSelectMode,
}: {
  chipTarget: DesignChipTarget | null;
  isVisible: boolean;
  pageKey: string;
  probeEnabled: boolean;
  remoteSessionId?: string | null;
  workspaceIdentity?: string;
  onEnableSelectMode: () => void;
}) {
  const { intl } = useTCodeIntl();
  const {
    services: { pluginManagementService },
    rpcReady,
  } = useWorkspaceServicesResolution(chipTarget?.workspacePath, remoteSessionId, workspaceIdentity);
  const pluginStore = useScopedPluginManagementStore(pluginManagementService);
  const pluginEnabled = pluginStore(
    (state) =>
      state.workspacePath === chipTarget?.workspacePath &&
      state.workspaceIdentity === (workspaceIdentity?.trim() || null) &&
      state.plugins.some((plugin) => plugin.id === DESIGN_PLUGIN_ID && plugin.enabled),
  );
  const initializePlugin = useCallback(async () => {
    if (!probeEnabled || !chipTarget || !rpcReady) return;
    await pluginStore.getState().initialize({
      workspacePath: chipTarget.workspacePath,
      workspaceIdentity,
      pluginService: pluginManagementService,
    });
  }, [chipTarget, pluginManagementService, pluginStore, probeEnabled, rpcReady, workspaceIdentity]);
  useEffect(() => {
    void initializePlugin();
  }, [initializePlugin]);

  const confirm = useConfirmDialog();
  const pendingSelection = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      pendingSelection.current?.abort();
      pendingSelection.current = null;
    },
    [chipTarget, isVisible, pageKey, pluginManagementService, workspaceIdentity],
  );

  const ensureSelectModeEnabled = useCallback(async () => {
    if (!isVisible || !probeEnabled || pendingSelection.current) return;
    const controller = new AbortController();
    pendingSelection.current = controller;
    try {
      await initializePlugin();
      if (controller.signal.aborted) return;
      const state = pluginStore.getState();
      if (!chipTarget || !rpcReady || state.error) {
        logger.warn("[browser-design] 无法读取 Design 插件状态", { rpcReady, error: state.error });
        toast(intl.formatMessage({ id: "browser.design.pluginCheckFailed" }), {
          variant: "warning",
        });
        return;
      }
      if (state.plugins.some((plugin) => plugin.id === DESIGN_PLUGIN_ID && plugin.enabled)) {
        onEnableSelectMode();
        return;
      }
      const confirmed = await confirm(
        {
          title: intl.formatMessage({ id: "browser.design.pluginRequired.title" }),
          description: intl.formatMessage({ id: "browser.design.pluginRequired.description" }),
          confirmLabel: intl.formatMessage({ id: "browser.design.pluginRequired.action" }),
          testId: "browser-design-plugin-required",
          showKeyboardHints: false,
        },
        controller.signal,
      );
      if (confirmed && !controller.signal.aborted) requestPluginStoreOpen(DESIGN_PLUGIN_ID);
    } finally {
      if (pendingSelection.current === controller) pendingSelection.current = null;
    }
  }, [
    chipTarget,
    confirm,
    initializePlugin,
    intl,
    isVisible,
    onEnableSelectMode,
    pluginStore,
    probeEnabled,
    rpcReady,
  ]);

  return { pluginEnabled, ensureSelectModeEnabled };
}
