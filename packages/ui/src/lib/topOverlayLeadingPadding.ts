/**
 * 侧栏收起时左上角浮层（侧栏开关、前进后退、新建、更新）盖在内容区顶栏上，
 * 顶栏需要让出的左侧留白。工作区顶栏与自动化/插件市场顶栏共用同一规则。
 */
export function resolveTopOverlayLeadingPaddingClass({
  isSidebarVisible,
  isMacDesktop,
  isMacFullscreen,
  hasUpdateReady,
}: {
  isSidebarVisible: boolean;
  isMacDesktop?: boolean;
  isMacFullscreen?: boolean;
  hasUpdateReady?: boolean;
}): string | false {
  if (isSidebarVisible) return false;
  if (isMacDesktop) {
    if (hasUpdateReady) return isMacFullscreen ? "pl-48" : "pl-66";
    return isMacFullscreen ? "pl-38" : "pl-58";
  }
  return hasUpdateReady ? "pl-44" : "pl-38";
}
