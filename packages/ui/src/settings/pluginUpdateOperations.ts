import type { TCodeInstalledPluginSummary } from "@tcode/shared";
import { hasInstallableUpdate, type StorePluginItem } from "./pluginStoreListing.js";

/** 完整插件ID对应的写操作；供没有市场条目的CUA/浏览器设置读取完整忙态。 */
export function isPluginOperationBusy(
  pluginId: string,
  operations: ReadonlyArray<{ id: string }>,
): boolean {
  return [
    "install",
    "restore",
    "uninstall",
    "update",
    "reset-config",
    "configure",
    "set-enabled",
  ].some((kind) => operations.some((operation) => operation.id === `plugin:${kind}:${pluginId}`));
}

// 市场和右侧推荐共用按插件的忙碌判定，避免安装一个插件时禁用整个推荐列表。
export function isItemBusy(
  item: Pick<StorePluginItem, "id" | "name" | "marketplace">,
  actions: { activeOperations: ReadonlyArray<{ id: string }>; togglingPluginId: string | null },
): boolean {
  return (
    isPluginOperationBusy(item.id, actions.activeOperations) ||
    actions.activeOperations.some(
      (operation) => operation.id === `plugin:install:${item.name}@${item.marketplace}`,
    ) ||
    actions.togglingPluginId === item.id
  );
}

/**
 * 「全部更新」每轮读 store 判断是否仍需更新：updateStatus 要等 loadInto 结束才变 none，
 * 行内更新已发出但未结束时只能靠 activeOperations 识别，否则同一插件会并发两次 plugins/update。
 */
export function needsPluginUpdate(
  state: {
    installedPlugins: readonly Pick<
      TCodeInstalledPluginSummary,
      "id" | "updateStatus" | "listing"
    >[];
    activeOperations: readonly { id: string }[];
  },
  pluginId: string,
): boolean {
  if (state.activeOperations.some((operation) => operation.id === `plugin:update:${pluginId}`)) {
    return false;
  }
  return hasInstallableUpdate(state.installedPlugins.find((plugin) => plugin.id === pluginId));
}

/**
 * 「全部更新」：逐个等待单插件更新，单个失败（含抛错）不中断后续插件。
 * guard 读 store 当前状态：批量耗时较长，期间用户可能切换 Scope 或在行内先更新了某个插件。
 * 上下文变化即中止，且不计入切换期间完成的那一个（runWorkspaceOperation 此时返回 false，但可能已落盘）。
 */
export async function updatePluginsSerially(
  pluginIds: readonly string[],
  update: (pluginId: string) => Promise<boolean>,
  guard: { isCurrent: () => boolean; needsUpdate: (pluginId: string) => boolean },
): Promise<{ succeeded: string[]; failed: string[]; aborted: boolean }> {
  const succeeded: string[] = [];
  const failed: string[] = [];
  for (const pluginId of pluginIds) {
    if (!guard.isCurrent()) return { succeeded, failed, aborted: true };
    if (!guard.needsUpdate(pluginId)) continue;
    const ok = await update(pluginId).catch(() => false);
    if (!guard.isCurrent()) return { succeeded, failed, aborted: true };
    (ok ? succeeded : failed).push(pluginId);
  }
  return { succeeded, failed, aborted: false };
}
