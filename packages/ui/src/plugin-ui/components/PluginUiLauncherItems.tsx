import { PuzzleIcon } from "lucide-react";
import { useEffect } from "react";
import { isRemoteWorkspaceIdentity } from "@tcode/shared";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { toast } from "@/components/ui/toast.js";
import { Spinner } from "@/components/ui/spinner.js";
import { useRecommendedUiPlugins } from "../adapters/useRecommendedUiPlugins.js";
import { resolveItemDisplayName } from "@/settings/pluginStoreListing.js";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { OpenPluginUiSideTabRequest } from "@/plugin-ui/contract.js";
import { documentViewerInstance } from "@/plugin-ui/contract.js";
import { resolvePluginUiSurfaceTitle } from "@/plugin-ui/adapters/usePluginUiSurfaces.js";
import { resolveLauncherSurface } from "../domain/launcherSurface.js";

export interface PluginUiLauncherItemsProps {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  /** 所属pane有效会话，包含就绪的草稿预热；null时不开放。 */
  sessionId: string | null;
  onOpenPluginUi: (request: OpenPluginUiSideTabRequest) => void;
  /** 菜单复用标准菜单项；空白页继续使用入口按钮样式。 */
  variant?: "launcher" | "menu";
  itemClassName?: string;
}

export function buildPluginUiLauncherItemId(pluginId: string, surfaceId: string): string {
  return `plugin-ui:${pluginId}/${surfaceId}`;
}

/**
 * "打开标签页"里的插件面板入口，与内建项共用列表/网格。
 * 旧分组容器会占据一个网格单元，导致插件全部挤在同一列；使用 Fragment 让按钮直接参与父级布局。
 */
export function PluginUiLauncherItems(props: PluginUiLauncherItemsProps) {
  const { intl, locale } = useTCodeIntl();
  const platform = useOptionalPlatform();
  const { entries, prepare, resolveSurface, isBusy, error } = useRecommendedUiPlugins(props);
  useEffect(() => {
    if (error) toast(error, { variant: "warning" });
  }, [error]);
  if (props.sessionId === null || entries.length === 0) return null;
  const sessionId = props.sessionId;
  return (
    <>
      {entries.map(({ pluginId, surfaceId, item, surface }) => {
        const title = surface
          ? resolvePluginUiSurfaceTitle(surface.title, locale) || surfaceId
          : resolveItemDisplayName(item, locale);
        const itemId = buildPluginUiLauncherItemId(pluginId, surfaceId);
        const busy = isBusy(item);
        const actionLabel = intl.formatMessage({
          id: busy
            ? "common.loading"
            : !item.installed
              ? "settings.plugins.store.install"
              : !item.info?.enabled
                ? "settings.plugins.store.menu.enable"
                : "settings.plugins.store.ui.open",
        });
        const open = async () => {
          if (!item.installed || !item.info?.enabled) {
            await prepare(item);
            return;
          }
          if (
            !platform?.pluginSandbox ||
            props.remoteSessionId ||
            isRemoteWorkspaceIdentity(props.workspaceIdentity ?? "")
          ) {
            toast(intl.formatMessage({ id: "settings.plugins.store.ui.unsupported" }));
            return;
          }
          // 菜单选中后会立即卸载本组件，异步重读的结果会被丢弃；菜单入口只用已加载的清单。
          const resolved = await resolveLauncherSurface({
            variant: props.variant ?? "launcher",
            surface,
            resolve: () => resolveSurface(pluginId, surfaceId),
          });
          if (resolved === undefined) return;
          if (!resolved) {
            toast(intl.formatMessage({ id: "settings.plugins.store.ui.unavailable" }));
            return;
          }
          props.onOpenPluginUi({
            parentSessionId: sessionId,
            surfaceId: resolved.id,
            serverName: resolved.server,
            pluginId: resolved.pluginId,
            resourceUri: resolved.resourceUri,
            ...documentViewerInstance(resolved.resourceUri),
            title: resolvePluginUiSurfaceTitle(resolved.title, locale),
            workspacePath: props.workspacePath,
            ...(props.workspaceIdentity ? { workspaceIdentity: props.workspaceIdentity } : {}),
            remoteSessionId: props.remoteSessionId ?? null,
          });
        };
        if (props.variant === "menu") {
          return (
            <DropdownMenuItem
              key={itemId}
              data-side-pane-add-item={itemId}
              disabled={busy}
              aria-busy={busy || undefined}
              onSelect={(event) => {
                if (!item.installed || !item.info?.enabled) event.preventDefault();
                void open();
              }}
            >
              <PuzzleIcon className="size-4 text-foreground-subtle" />
              <span className="min-w-0 truncate">{title}</span>
              <span className="ml-auto flex items-center gap-1.5 text-foreground-subtle">
                {busy ? <Spinner className="size-3.5" /> : null}
                {actionLabel}
              </span>
            </DropdownMenuItem>
          );
        }
        return (
          <button
            key={itemId}
            type="button"
            data-side-pane-open-tab-item={itemId}
            className={props.itemClassName}
            onClick={() => void open()}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            <PuzzleIcon className="size-4 text-foreground-subtle" />
            <span className="side-pane-open-tab-button-label min-w-0 flex-1 truncate text-left">
              {title}
            </span>
            <span className="truncate text-ui-sm text-foreground-subtlest">
              {busy ? <Spinner className="size-3.5" /> : actionLabel}
            </span>
          </button>
        );
      })}
    </>
  );
}
