import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import { WorkspaceHeaderActionSection } from "../src/WorkspaceHeaderSections/WorkspaceHeaderActionSection.js";

const SHARE_TRIGGER_MARKER = 'data-testid="conversation-share-trigger"';

function renderActionSection(props: { activeTaskId?: string | null; isDesktop?: boolean }): string {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(
        TooltipProvider,
        null,
        createElement(WorkspaceHeaderActionSection, {
          variant: "draft",
          workspaceAbsPath: "/workspace",
          isTerminalOpen: false,
          isSidePaneOpen: true,
          onToggleTerminal: () => {},
          onToggleSidePane: () => {},
          simplifyForNarrowRemote: true,
          ...props,
        }),
      ),
    ),
  );
}

test("桌面端存在活动任务时显示分享入口，不依赖账号登录态", () => {
  assert.ok(
    renderActionSection({ activeTaskId: "task-1", isDesktop: true }).includes(SHARE_TRIGGER_MARKER),
  );
  assert.ok(renderActionSection({ activeTaskId: "task-1" }).includes(SHARE_TRIGGER_MARKER));
});

test("没有活动任务或非桌面端时不显示分享入口", () => {
  assert.equal(
    renderActionSection({ activeTaskId: null, isDesktop: true }).includes(SHARE_TRIGGER_MARKER),
    false,
  );
  assert.equal(
    renderActionSection({ activeTaskId: "task-1", isDesktop: false }).includes(
      SHARE_TRIGGER_MARKER,
    ),
    false,
  );
});
