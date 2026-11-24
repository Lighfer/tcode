import { Download, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { canUpdatePluginItem, type StorePluginItem } from "./pluginStoreListing.js";
import type { PluginStoreActions } from "./PluginStoreCard.js";

/** 可更新集合与行内入口一致；批次期间不重复启动，但不屏蔽其他插件管理动作。 */
export function PluginUpdateAllButton(props: {
  items: readonly StorePluginItem[];
  actions: PluginStoreActions;
  pending: boolean;
  onUpdateAll(pluginIds: string[]): void;
}) {
  const { intl } = useTCodeIntl();
  const ids = props.items.filter(canUpdatePluginItem).map((item) => item.id);
  if (!ids.length) return null;
  const busy =
    props.pending ||
    props.actions.activeOperations.some((operation) => operation.id.startsWith("plugin:update:"));
  return (
    <Button
      type="button"
      data-testid="plugin-settings-update-all"
      variant="outline"
      disabled={busy}
      onClick={() => props.onUpdateAll(ids)}
    >
      {busy ? (
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <Download className="size-3.5" aria-hidden="true" />
      )}
      {intl.formatMessage({ id: "settings.plugins.updateAll" }, { count: String(ids.length) })}
    </Button>
  );
}
