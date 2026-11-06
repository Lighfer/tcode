import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { IPluginManagementService } from "@tcode/services";
import type { createPluginManagementStore } from "@/store/pluginManagementStore.js";
import type { StorePluginItem } from "./pluginStoreListing.js";
import { resolvePluginDisplayName } from "./pluginStoreListing.js";
import { needsPluginUpdate, updatePluginsSerially } from "./pluginUpdateOperations.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { toast } from "@/components/ui/toast.js";

/** 批量更新只拥有UI批次；配置写入和逐项刷新仍由原插件store/CLI执行。 */
export function usePluginUpdateAll(input: {
  store: ReturnType<typeof createPluginManagementStore>;
  service: IPluginManagementService;
  targetKey: string;
  configScope: string;
  ready: boolean;
  items: ReadonlyMap<string, StorePluginItem>;
}) {
  const { intl, locale } = useTCodeIntl();
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  // A→B→A也必须撤销旧批次，不能只在异步完成时比较当前路径。
  useLayoutEffect(
    () => () => active.current?.abort(),
    [input.store, input.targetKey, input.configScope, input.ready],
  );
  const updateAll = useCallback(
    async (pluginIds: string[]) => {
      if (active.current && !active.current.signal.aborted) return;
      const contextKey = () => {
        const state = input.store.getState();
        return JSON.stringify([
          state.workspacePath,
          state.workspaceIdentity,
          state.authorityKey,
          state.configScope,
        ]);
      };
      const startKey = contextKey();
      const batch = new AbortController();
      active.current = batch;
      setPending(true);
      try {
        const { succeeded, failed, aborted } = await updatePluginsSerially(
          pluginIds,
          (pluginId) => input.store.getState().updatePlugin(pluginId, input.service),
          {
            isCurrent: () => !batch.signal.aborted && contextKey() === startKey,
            needsUpdate: (pluginId) => needsPluginUpdate(input.store.getState(), pluginId),
          },
        );
        if (aborted) {
          toast(
            intl.formatMessage(
              { id: "settings.plugins.updateAll.aborted" },
              { count: String(succeeded.length) },
            ),
          );
          return;
        }
        toast(
          failed.length === 0
            ? intl.formatMessage(
                { id: "settings.plugins.updateAll.done" },
                { count: String(succeeded.length) },
              )
            : intl.formatMessage(
                { id: "settings.plugins.updateAll.partial" },
                {
                  succeeded: String(succeeded.length),
                  failed: String(failed.length),
                  plugins: failed
                    .map((id) =>
                      resolvePluginDisplayName(input.items.get(id) ?? { name: id }, locale),
                    )
                    .join(", "),
                },
              ),
          failed.length === 0 ? undefined : { variant: "warning" },
        );
      } finally {
        if (active.current === batch) {
          active.current = null;
          setPending(false);
        }
      }
    },
    [input.store, input.service, input.items, intl, locale],
  );
  return { pending, updateAll };
}
