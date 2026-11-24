import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowUpToLine, X } from "lucide-react";
import {
  TID_BROWSER_DESIGN_INSPECTOR,
  TID_BROWSER_DESIGN_INSPECTOR_CLOSE,
  TID_BROWSER_DESIGN_SELECT_PARENT,
} from "@tcode/shared";
import type { Translate } from "@/browser-use/BrowserDesignFields.js";
import {
  buildDesignInspectorPalette,
  DesignElementProperties,
  DesignPageVariables,
  DesignSourceStatus,
} from "@/browser-use/BrowserDesignInspectorParts.js";
import type { BrowserDesignModeController } from "@/browser-use/useBrowserDesignMode.js";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

/** 内置浏览器设计模式右侧属性检查器：展示并直接修改选中元素样式及页面 CSS 变量。 */
export function BrowserDesignInspector({ design }: { design: BrowserDesignModeController }) {
  const { intl } = useTCodeIntl();
  const t: Translate = (id, values) => intl.formatMessage({ id }, values);
  const palette = buildDesignInspectorPalette(design.tweakControls);
  const { selections } = design;
  const primary = selections.at(-1);
  const title =
    selections.length > 1
      ? t("browser.design.inspector.selectedCount", { count: String(selections.length) })
      : primary
        ? t(`browser.design.edit.kind.${primary.kind}`)
        : t("browser.design.inspector.title");
  const titleHint = primary
    ? primary.element.accessibleName || primary.element.text || primary.element.tagName
    : title;
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z")
      return;
    if (target.dataset.designDraft === "true") return;
    event.preventDefault();
    void (event.shiftKey ? design.redo() : design.undo());
  };
  return (
    <aside
      aria-label={t("browser.design.inspector.title")}
      className="absolute top-3 right-3 z-20 flex max-h-[calc(100%-1.5rem)] w-64 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg @max-[720px]/browser-canvas:w-48"
      data-testid={TID_BROWSER_DESIGN_INSPECTOR}
      data-selected-count={selections.length}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border pr-1.5 pl-3 @max-[720px]/browser-canvas:pl-2">
        <span className="min-w-0 flex-1 truncate text-ui-base font-semibold" title={titleHint}>
          {title}
        </span>
        {primary ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t("browser.design.edit.parent")}
            data-testid={TID_BROWSER_DESIGN_SELECT_PARENT}
            title={t("browser.design.edit.parent")}
            onClick={design.selectParent}
          >
            <ArrowUpToLine className="size-3.5" />
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t("browser.design.inspector.close")}
          data-testid={TID_BROWSER_DESIGN_INSPECTOR_CLOSE}
          title={t("browser.design.inspector.close")}
          onClick={() => design.setPanelOpen(false)}
        >
          <X className="size-3.5" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {primary ? (
          <>
            <DesignSourceStatus design={design} t={t} />
            <DesignElementProperties design={design} palette={palette} t={t} />
          </>
        ) : (
          <p className="px-3 py-3 text-ui-sm text-foreground-subtle">
            {t("browser.design.inspector.empty")}
          </p>
        )}
        <DesignPageVariables design={design} palette={palette} t={t} />
      </div>
    </aside>
  );
}
