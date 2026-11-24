import { PuzzleIcon, type LucideIcon } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { isRemoteWorkspaceIdentity } from "@tcode/shared";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { toast } from "@/components/ui/toast.js";
import { buttonVariants } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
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

/**
 * 「打开标签页」条目：内置应用、UI 插件与扩展共用的横向行。
 * 没有 onOpen 时是只读的状态行：不渲染按钮与胶囊，悬停经 title 显示说明。
 */
export function SidePaneLauncherRow({
  itemId,
  icon: Icon,
  avatar,
  label,
  description,
  descriptionTag,
  actionLabel,
  loading,
  disabled,
  title,
  testId,
  onOpen,
}: {
  itemId: string;
  icon: LucideIcon;
  avatar?: ReactNode;
  label: string;
  description?: string;
  descriptionTag?: string;
  actionLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  title?: string;
  testId?: string;
  onOpen?: () => void;
}) {
  const { intl } = useTCodeIntl();
  const content = (
    <>
      {avatar ?? (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface">
          <Icon className="size-6 text-foreground-subtle" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ui-base font-semibold text-foreground">{label}</span>
        {description || descriptionTag ? (
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-ui-sm text-foreground-subtle">
            {descriptionTag ? (
              <span className="inline-flex h-4 shrink-0 items-center rounded-sm bg-tag px-1 text-ui-xs font-medium">
                {descriptionTag}
              </span>
            ) : null}
            {description ? (
              <span className="truncate" title={title ? undefined : description}>
                {description}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    </>
  );
  if (!onOpen) {
    return (
      <div
        data-side-pane-open-tab-item={itemId}
        data-testid={testId}
        title={title}
        className="flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-2.5 text-left"
      >
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-side-pane-open-tab-item={itemId}
      data-testid={testId}
      title={title}
      className="flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-input-border-focused"
      onClick={onOpen}
      disabled={disabled}
      aria-busy={loading || undefined}
    >
      {content}
      <span
        aria-hidden="true"
        className={cn(
          buttonVariants({ variant: "secondary", size: "sm" }),
          "shrink-0 rounded-full",
        )}
      >
        {loading ? (
          <Spinner
            data-testid="side-pane-plugin-progress"
            className="size-3.5 motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : null}
        {actionLabel ?? intl.formatMessage({ id: "settings.plugins.store.ui.open" })}
      </span>
    </button>
  );
}
