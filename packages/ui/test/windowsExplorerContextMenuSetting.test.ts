import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { GeneralSectionContent } from "../src/settingsPageHelpers.js";

type GeneralProps = ComponentProps<typeof GeneralSectionContent>;

const noop = async () => {};

/** 禁用的开关会输出 `disabled=""` 属性；不能匹配 class 里的 `data-disabled:` 样式类名。 */
const DISABLED_ATTRIBUTE = /\sdisabled=""/u;

/** 只填写必填项的最小属性集，其余走组件默认值；与设置页真实传入的字段同名同形。 */
function createGeneralProps(overrides: Partial<GeneralProps> = {}): GeneralProps {
  return {
    localePreference: "zh-CN",
    notificationEnabled: true,
    notificationSoundEnabled: true,
    closeToTrayOnWindows: true,
    receivePreviewUpdates: false,
    autoDownloadAndInstallUpdates: false,
    dataBaseDir: "",
    terminalInheritSystemProfile: true,
    terminalFontFamily: "",
    nativeSearchEnhancementsEnabled: true,
    defaultHomeDir: "C:\\Users\\tester",
    setLocalePreference: () => {},
    setNotificationEnabled: () => {},
    setNotificationSoundEnabled: () => {},
    taskAutoArchiveEnabled: false,
    taskAutoArchiveOlderThanDays: 7,
    messageStreamShowReasoning: true,
    messageStreamShowTodos: false,
    toolGroupingExploreEnabled: true,
    toolGroupingTerminalEnabled: true,
    toolGroupingChangesEnabled: false,
    tcodeInteractionBehavior: "queue",
    onDataBaseDirChange: noop,
    onSelectDataBaseDir: async () => null,
    onTerminalInheritSystemProfileChange: noop,
    onTerminalFontFamilyChange: noop,
    onNativeSearchEnhancementsEnabledChange: noop,
    onTaskAutoArchiveEnabledChange: noop,
    onTaskAutoArchiveOlderThanDaysChange: noop,
    onCloseToTrayOnWindowsChange: noop,
    onReceivePreviewUpdatesChange: noop,
    onAutoDownloadAndInstallUpdatesChange: noop,
    onMessageStreamShowReasoningChange: noop,
    onMessageStreamShowTodosChange: noop,
    onToolGroupingExploreEnabledChange: noop,
    onToolGroupingTerminalEnabledChange: noop,
    onToolGroupingChangesEnabledChange: noop,
    onTCodeInteractionBehaviorChange: noop,
    ...overrides,
  };
}

function renderGeneral(overrides: Partial<GeneralProps>, locale: "zh-CN" | "en-US" = "zh-CN") {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: locale },
      createElement(
        TooltipProvider,
        null,
        createElement(GeneralSectionContent, createGeneralProps(overrides)),
      ),
    ),
  );
}

/** 取出带指定 aria-label 的开关按钮标签，便于断言选中与禁用状态。 */
function findSwitchTag(markup: string, label: string): string | undefined {
  return markup.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`, "u"))?.[0];
}

test("Windows 桌面端在常规设置中展示资源管理器右键菜单开关，默认关闭", () => {
  const markup = renderGeneral({ isDesktop: true, isWindowsDesktop: true });

  const switchTag = findSwitchTag(markup, "资源管理器右键菜单");
  assert.ok(switchTag, "Windows 桌面端必须出现右键菜单开关");
  assert.match(switchTag, /role="switch"/u);
  assert.match(switchTag, /aria-checked="false"/u);
  assert.doesNotMatch(switchTag, DISABLED_ATTRIBUTE);
});

test("开关的选中状态完全由 windowsExplorerContextMenuEnabled 决定", () => {
  const markup = renderGeneral({
    isDesktop: true,
    isWindowsDesktop: true,
    windowsExplorerContextMenuEnabled: true,
  });

  assert.match(findSwitchTag(markup, "资源管理器右键菜单") ?? "", /aria-checked="true"/u);
});

test("注册表操作进行中开关被禁用，避免连续切换", () => {
  const markup = renderGeneral({
    isDesktop: true,
    isWindowsDesktop: true,
    windowsExplorerContextMenuPending: true,
  });

  assert.match(findSwitchTag(markup, "资源管理器右键菜单") ?? "", DISABLED_ATTRIBUTE);
});

test("非 Windows 桌面端与 Web 端不展示右键菜单开关", () => {
  assert.equal(
    renderGeneral({ isDesktop: true, isWindowsDesktop: false, isLinuxDesktop: true }).includes(
      "资源管理器右键菜单",
    ),
    false,
  );
  assert.equal(renderGeneral({ isDesktop: false }).includes("资源管理器右键菜单"), false);
});

test("英文界面使用英文文案", () => {
  const markup = renderGeneral({ isDesktop: true, isWindowsDesktop: true }, "en-US");

  assert.ok(findSwitchTag(markup, "Explorer context menu"));
});

test("两种语言都提供开关、描述、开启失败、关闭失败与不支持提示", () => {
  const keys = [
    "settings.windowsExplorerContextMenu",
    "settings.windowsExplorerContextMenuDescription",
    "settings.windowsExplorerContextMenuEnableFailed",
    "settings.windowsExplorerContextMenuDisableFailed",
    "settings.windowsExplorerContextMenuUnsupported",
  ] as const;

  for (const key of keys) {
    assert.ok(zhCN[key], `zh-CN 缺少 ${key}`);
    assert.ok(enUS[key], `en-US 缺少 ${key}`);
  }
  assert.match(zhCN["settings.windowsExplorerContextMenuEnableFailed"] ?? "", /\{reason\}/u);
  assert.match(enUS["settings.windowsExplorerContextMenuDisableFailed"] ?? "", /\{reason\}/u);
});

test("设置页只通过平台接口切换右键菜单，不直接写设置，也不另存开关状态", () => {
  const source = readFileSync(new URL("../src/SettingsPage.tsx", import.meta.url), "utf8");

  // Main 是注册表与设置的唯一所有者；Renderer 直接写设置会让设置领先于注册表。
  assert.match(source, /platform\.setWindowsExplorerContextMenuEnabled\?\.\(enabled\)/u);
  assert.doesNotMatch(
    source,
    /(updateSharedSettings|settingService\.update)\(\{\s*windowsExplorerContextMenuEnabled/u,
  );
  // 取值只来自共享设置快照，没有第二份本地状态。
  assert.match(
    source,
    /windowsExplorerContextMenuEnabled=\{\s*sharedSettings\?\.windowsExplorerContextMenuEnabled \?\? false\s*\}/u,
  );
  assert.doesNotMatch(source, /useState[^;]*windowsExplorerContextMenuEnabled/u);
});
