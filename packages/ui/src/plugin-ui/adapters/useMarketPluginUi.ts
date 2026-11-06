import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isRemoteWorkspaceIdentity } from "@tcode/shared";
import type { PluginUiSurfaceEntry } from "@tcode/services";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { toast } from "@/components/ui/toast.js";
import { logger } from "@/logger.js";
import { documentViewerInstance, type DraftPluginUiOpenRequest } from "@/plugin-ui/contract.js";
import { resolvePluginUiSurfaceTitle } from "./usePluginUiSurfaces.js";

/** 市场只查询真实面板并委托根草稿导航，不创建会话或复制插件安装状态。 */
export function useMarketPluginUi(target: {
  workspacePath?: string | null;
  workspaceIdentity?: string;
  onOpenDraftUi?: (request: DraftPluginUiOpenRequest) => void;
}) {
  const platform = useOptionalPlatform();
  const services = useWorkspaceServices(target.workspacePath, undefined, target.workspaceIdentity);
  const bridge = services.pluginUiBridgeService;
  const { intl, locale } = useTCodeIntl();
  const key = target.workspaceIdentity?.trim() || target.workspacePath || "";
  const context = useMemo(() => ({ key, bridge }), [key, bridge]);
  const current = useRef<typeof context | null>(context);
  current.current = context;
  useEffect(() => {
    current.current = context;
    return () => {
      current.current = null;
    };
  }, [context]);
  const [selection, setSelection] = useState<{
    context: typeof context;
    surfaces: PluginUiSurfaceEntry[];
  } | null>(null);
  const closeSelection = useCallback(() => setSelection(null), []);
  const selectSurface = useCallback(
    (surface: PluginUiSurfaceEntry) => {
      if (current.current !== context || !target.workspacePath || !target.onOpenDraftUi) return;
      target.onOpenDraftUi({
        workspacePath: target.workspacePath,
        workspaceIdentity: target.workspaceIdentity,
        pluginId: surface.pluginId,
        surfaceId: surface.id,
        serverName: surface.server,
        resourceUri: surface.resourceUri,
        ...documentViewerInstance(surface.resourceUri),
        title: resolvePluginUiSurfaceTitle(surface.title, locale),
      });
      closeSelection();
    },
    [closeSelection, context, locale, target],
  );
  const open = useCallback(
    async (pluginId: string, enable?: () => Promise<boolean>) => {
      if (
        !platform?.pluginSandbox ||
        !bridge ||
        isRemoteWorkspaceIdentity(target.workspaceIdentity ?? "")
      ) {
        toast(intl.formatMessage({ id: "settings.plugins.store.ui.unsupported" }));
        return;
      }
      if (!target.workspacePath || !target.onOpenDraftUi) {
        toast(intl.formatMessage({ id: "settings.plugins.store.ui.needsSession" }));
        return;
      }
      try {
        if (enable && !(await enable())) return;
        if (current.current !== context) return;
        const surfaces = (
          await bridge.listSurfaces({
            workspacePath: target.workspacePath,
            workspaceIdentity: target.workspaceIdentity,
          })
        ).filter((surface) => surface.pluginId === pluginId);
        if (current.current !== context) return;
        if (surfaces.length === 1) selectSurface(surfaces[0]!);
        else if (surfaces.length > 1) setSelection({ context, surfaces });
        else toast(intl.formatMessage({ id: "settings.plugins.store.ui.unavailable" }));
      } catch (cause) {
        if (current.current !== context) return;
        logger.warn("[plugins] 打开插件界面失败", { pluginId, cause });
        toast(intl.formatMessage({ id: "settings.plugins.store.ui.unavailable" }));
      }
    },
    [bridge, context, intl, platform, selectSurface, target],
  );
  return {
    open,
    surfaces: selection?.context === context ? selection.surfaces : [],
    selectSurface,
    closeSelection,
  };
}
