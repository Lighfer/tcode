import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TID_WORKSPACE_HELP_MENU_TRIGGER, type IPlatformService } from "@tcode/shared";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import { PlatformProvider } from "../src/hooks/usePlatform.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import { AutomationsMainBreadcrumbFrame } from "../src/settings/AutomationsMainBreadcrumbFrame.js";
import { resolveTopOverlayLeadingPaddingClass } from "../src/lib/topOverlayLeadingPadding.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
const platform = {} as IPlatformService;

function renderFrame(input: {
  isDesktop: boolean;
  leadingInsetClassName: string | false;
  showWindowControls: boolean;
}): string {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(
        TooltipProvider,
        null,
        createElement(
          PlatformProvider,
          { platform },
          createElement(
            AutomationsMainBreadcrumbFrame,
            {
              ...input,
              ariaLabel: "自动化导航",
              sectionLabel: "自动化",
            },
            createElement("div", { "data-testid": "frame-child" }, "内容"),
          ),
        ),
      ),
    ),
  );
}

test("Web 端自动化与插件市场顶栏不显示桌面拖拽区和窗口控件", () => {
  const markup = renderFrame({
    isDesktop: false,
    leadingInsetClassName: false,
    showWindowControls: false,
  });

  assert.match(markup, /data-testid="frame-child"/u);
  assert.doesNotMatch(markup, /automations-main-drag-region/u);
  assert.doesNotMatch(markup, /desktop-window-controls/u);
  assert.doesNotMatch(markup, new RegExp(TID_WORKSPACE_HELP_MENU_TRIGGER, "u"));
});

test("macOS 桌面顶栏显示拖拽区与帮助入口，但不显示自绘窗口按钮", () => {
  const markup = renderFrame({
    isDesktop: true,
    leadingInsetClassName: "pl-58",
    showWindowControls: false,
  });

  assert.match(markup, /automations-main-drag-region/u);
  assert.match(markup, /pl-58/u);
  assert.match(markup, new RegExp(TID_WORKSPACE_HELP_MENU_TRIGGER, "u"));
  assert.doesNotMatch(markup, /desktop-window-controls/u);
});

test("Windows/Linux 桌面顶栏在 no-drag 操作区显示帮助入口和窗口按钮", () => {
  const markup = renderFrame({
    isDesktop: true,
    leadingInsetClassName: "pl-38",
    showWindowControls: true,
  });

  assert.match(markup, /automations-main-drag-region/u);
  assert.match(markup, /pl-38/u);
  assert.match(markup, new RegExp(TID_WORKSPACE_HELP_MENU_TRIGGER, "u"));
  assert.match(markup, /desktop-window-controls/u);
  assert.match(markup, /\[app-region:no-drag\]/u);
});

test("侧栏收起时的顶栏左侧留白与工作区顶栏规则一致", () => {
  assert.equal(
    resolveTopOverlayLeadingPaddingClass({ isSidebarVisible: true, isMacDesktop: true }),
    false,
  );
  assert.equal(
    resolveTopOverlayLeadingPaddingClass({ isSidebarVisible: false, isMacDesktop: true }),
    "pl-58",
  );
  assert.equal(
    resolveTopOverlayLeadingPaddingClass({
      isSidebarVisible: false,
      isMacDesktop: true,
      isMacFullscreen: true,
      hasUpdateReady: true,
    }),
    "pl-48",
  );
  assert.equal(resolveTopOverlayLeadingPaddingClass({ isSidebarVisible: false }), "pl-38");
  assert.equal(
    resolveTopOverlayLeadingPaddingClass({ isSidebarVisible: false, hasUpdateReady: true }),
    "pl-44",
  );
});

test("WorkspaceShellLayout 的自动化与插件市场顶栏都接入帮助和窗口控件", async () => {
  const layout = await readFile(join(UI_SRC_DIR, "app-shell/WorkspaceShellLayout.tsx"), "utf8");

  assert.equal(
    layout.match(/leadingInsetClassName=\{topOverlayLeadingInsetClassName\}/gu)?.length,
    2,
  );
  assert.equal(layout.match(/showWindowControls=\{usesInlineWindowControls\}/gu)?.length, 3);
});

test("更新确认使用专用窄窗口样式，普通确认框样式保持不变", async () => {
  const source = await readFile(join(UI_SRC_DIR, "ConfirmDialog.tsx"), "utf8");

  assert.match(source, /displayedRequest\?\.presentation === "update-confirmation"/u);
  assert.match(
    source,
    /isUpdateConfirmation && "w-\[calc\(100%-2rem\)\] max-w-md gap-4 bg-popover"/u,
  );
  assert.match(source, /isUpdateConfirmation && "text-ui-base font-medium"/u);
  assert.match(source, /isUpdateConfirmation && "pt-0 text-ui-sm leading-relaxed"/u);
  assert.match(source, /isUpdateConfirmation && "flex-row flex-wrap justify-end"/u);
  assert.equal(
    source.match(/isUpdateConfirmation \? "gap-1 px-2\.5" : "h-9 gap-3 px-4"/gu)?.length,
    2,
  );
  assert.match(
    source,
    /isAutomationConfirmation \? AUTOMATION_CONFIRM_DIALOG_CONTENT_CLASS : "sm:max-w-md"/u,
  );
  assert.match(source, /"text-ui-lg font-semibold text-foreground"/u);
});
