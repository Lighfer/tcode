import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useRunningBackgroundTaskElapsedClock } from "@/hooks/useRunningBackgroundTaskElapsedClock.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { runUserAction } from "@/lib/userActionTelemetry.js";
import { isStoreItemInstallBlocked, type StorePluginItem } from "@/settings/pluginStoreListing.js";

/** 安装耗时超过该秒数后，按钮上才显示已耗时，避免快速安装时文字闪动。 */
const INSTALL_ELAPSED_VISIBLE_SECONDS = 3;

/** 安装按钮只依赖的动作与进行中操作，商店的完整动作集可直接传入。 */
interface PluginStoreInstallActions {
  onInstall: (item: StorePluginItem) => void;
  activeOperations: ReadonlyArray<{ id: string; startedAt?: number }>;
}

/** 安装/恢复胶囊按钮（未安装条目的卡片与详情页主按钮共用）。 */
export function PluginStoreInstallButton({
  item,
  actions,
  size = "sm",
}: {
  item: StorePluginItem;
  actions: PluginStoreInstallActions;
  size?: "sm" | "default" | "lg";
}) {
  const { intl } = useTCodeIntl();
  const blocked = isStoreItemInstallBlocked(item);
  const installOperation = actions.activeOperations.find(
    (operation) =>
      operation.id === `plugin:install:${item.name}@${item.marketplace}` ||
      operation.id === `plugin:restore:${item.id}`,
  );
  const installing = installOperation !== undefined;
  // 文件很多的插件要复制并校验全部文件，安装可能超过一分钟，界面只显示“安装中”会让人以为卡住；
  // 安装期间每秒刷新一次已耗时，让用户能区分“还在进行”和“没有响应”。
  const now = useRunningBackgroundTaskElapsedClock(!blocked && installing ? 1 : 0);
  if (blocked) {
    return (
      <Button
        type="button"
        data-testid="plugin-store-install"
        data-plugin-id={item.id}
        data-install-blocked="requires-update"
        variant="secondary"
        size={size}
        className="rounded-full"
        disabled
      >
        {intl.formatMessage({ id: "settings.plugins.store.extension.requiresUpdate" })}
      </Button>
    );
  }
  const elapsedSeconds =
    installOperation?.startedAt === undefined
      ? 0
      : Math.max(0, Math.floor((now - installOperation.startedAt) / 1000));

  return (
    <Button
      type="button"
      data-testid="plugin-store-install"
      data-plugin-id={item.id}
      variant="secondary"
      size={size}
      className="rounded-full"
      disabled={installing}
      title={
        installing
          ? intl.formatMessage({ id: "settings.plugins.marketplace.installingHint" })
          : undefined
      }
      onClick={(event) => {
        event.stopPropagation();
        runUserAction({
          input: { featureId: "extension.plugin", action: "install", trigger: "button" },
          operation: () => actions.onInstall(item),
          completed: { resultSource: "optimistic_projection" },
          failureStage: "plugin_install",
        });
      }}
    >
      {installing ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
      {installing
        ? elapsedSeconds >= INSTALL_ELAPSED_VISIBLE_SECONDS
          ? intl.formatMessage(
              { id: "settings.plugins.marketplace.installingElapsed" },
              { seconds: elapsedSeconds },
            )
          : intl.formatMessage({ id: "settings.plugins.marketplace.installing" })
        : intl.formatMessage({ id: "settings.plugins.store.install" })}
    </Button>
  );
}
