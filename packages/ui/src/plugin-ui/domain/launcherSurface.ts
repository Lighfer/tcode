import type { PluginUiSurfaceEntry } from "@tcode/services";

/** `undefined` 表示入口已不属于当前目标，应静默放弃；`null` 表示面板不可用。 */
type LauncherSurfaceResolution = PluginUiSurfaceEntry | null | undefined;

/**
 * 决定入口被点击时使用哪份面板清单。
 *
 * 菜单项被选中后菜单立即关闭并卸载入口组件，卸载后异步重读面板清单的结果会因"已不是当前目标"被丢弃，
 * 表现为点击"打开界面"没有任何反应。因此菜单入口只使用展开菜单时已加载的清单，同步给出结果；
 * 空白页入口不会卸载，继续重读以拿到最新清单。
 */
export async function resolveLauncherSurface(input: {
  variant: "launcher" | "menu";
  /** 入口条目随组件已加载的面板清单；清单中没有该面板时为 `undefined`。 */
  surface: PluginUiSurfaceEntry | undefined;
  /** 向桥重读面板清单，仅空白页入口使用。 */
  resolve: () => Promise<LauncherSurfaceResolution>;
}): Promise<LauncherSurfaceResolution> {
  if (input.variant === "menu") return input.surface ?? null;
  return input.resolve();
}
