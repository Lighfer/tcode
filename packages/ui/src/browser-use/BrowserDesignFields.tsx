import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { parseCssColor, toHexColor } from "@tcode/design-runtime";
import { joinColor, splitColor } from "@/browser-use/browserDesignProperties.js";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";

// 属性面板的数值 / 颜色字段：数字输入支持回车/失焦提交、↑↓微调、拖拽标签改值。

export type Translate = (id: string, values?: Record<string, string>) => string;

const FIELD_CLASS =
  "flex h-7 min-w-0 items-center rounded-md border border-input-border bg-input text-ui-sm hover:border-input-border-hover focus-within:border-input-border-focused focus-within:bg-input-focused";

const round = (value: number, step: number) => {
  const decimals = String(step).split(".")[1]?.length ?? 0;
  return Number(value.toFixed(decimals));
};

export function NumberField({
  dataAttribute,
  disabled,
  label,
  max = Number.POSITIVE_INFINITY,
  min = 0,
  onCommit,
  onPreview,
  prefix,
  step = 1,
  suffix,
  value,
}: {
  dataAttribute: Record<string, string>;
  disabled?: boolean;
  label: string;
  max?: number;
  min?: number;
  onCommit: (value: number) => void;
  onPreview?: (value: number) => void;
  prefix?: ReactNode;
  step?: number;
  suffix?: string;
  value: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (next: number) => round(Math.max(min, Math.min(max, next)), step);
  const startScrub = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (disabled) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    let last = value;
    const move = (moveEvent: PointerEvent) => {
      const delta =
        Math.round((moveEvent.clientX - startX) / 3) * step * (moveEvent.shiftKey ? 10 : 1);
      last = clamp(value + delta);
      onPreview?.(last);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (last !== value) onCommit(last);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };
  const cancelledRef = useRef(false);
  const commitDraft = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    if (draft === null) return;
    setDraft(null);
    const parsed = Number.parseFloat(draft);
    if (Number.isFinite(parsed) && clamp(parsed) !== value) onCommit(clamp(parsed));
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      setDraft(null);
      const next = clamp(
        value + (event.key === "ArrowUp" ? step : -step) * (event.shiftKey ? 10 : 1),
      );
      if (next !== value) onCommit(next);
    } else if (event.key === "Enter") {
      commitDraft();
    } else if (event.key === "Escape") {
      cancelledRef.current = true;
      setDraft(null);
      event.currentTarget.blur();
    }
  };
  return (
    <label className={cn(FIELD_CLASS, disabled && "opacity-60")} title={label}>
      {prefix === undefined ? (
        <span aria-hidden="true" className="w-2 shrink-0" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "grid h-full w-6 shrink-0 place-items-center text-foreground-subtle select-none",
            !disabled && "cursor-ew-resize hover:text-foreground",
          )}
          onPointerDown={startScrub}
        >
          {prefix}
        </span>
      )}
      <input
        {...dataAttribute}
        aria-label={label}
        data-design-draft={draft !== null}
        className="h-full w-full min-w-0 bg-transparent tabular-nums outline-none disabled:cursor-not-allowed"
        disabled={disabled}
        inputMode="decimal"
        value={draft ?? String(value)}
        onBlur={commitDraft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {suffix ? <span className="shrink-0 pr-2 text-foreground-subtle">{suffix}</span> : null}
    </label>
  );
}

export interface PaletteColor {
  name: string;
  value: string;
}

export function ColorField({
  dataAttribute,
  disabled,
  label,
  onCommit,
  onPreview,
  palette,
  t,
  value,
}: {
  dataAttribute: Record<string, string>;
  disabled?: boolean;
  label: string;
  onCommit: (value: string) => void;
  onPreview?: (value: string) => void;
  palette: readonly PaletteColor[];
  t: Translate;
  value: string;
}) {
  const { hex, alpha } = splitColor(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [alphaDraft, setAlphaDraft] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const openedHexRef = useRef(hex);
  const openedValueRef = useRef(value);
  const committedInPopoverRef = useRef(false);
  const hexCancelledRef = useRef(false);
  const alphaCancelledRef = useRef(false);
  const commitColor = (nextHex: string, nextAlpha: number) => {
    const changedHex = nextHex.toLowerCase() !== hex.toLowerCase();
    const effectiveAlpha = nextAlpha === 0 && changedHex ? 100 : nextAlpha;
    if (changedHex || effectiveAlpha !== alpha) commitInPopover(joinColor(nextHex, effectiveAlpha));
  };
  function commitInPopover(next: string) {
    openedHexRef.current = splitColor(next).hex;
    openedValueRef.current = next;
    committedInPopoverRef.current = true;
    onCommit(next);
  }
  const settlePreviewed = (finalHex: string) => {
    setPicked(null);
    const opened = splitColor(openedValueRef.current);
    if (finalHex.toLowerCase() !== openedHexRef.current.toLowerCase()) {
      commitInPopover(joinColor(finalHex, opened.alpha === 0 ? 100 : opened.alpha));
    } else if (committedInPopoverRef.current) {
      onCommit(openedValueRef.current);
    } else {
      onPreview?.(openedValueRef.current);
    }
  };
  const commitHex = () => {
    if (hexCancelledRef.current) {
      hexCancelledRef.current = false;
      return;
    }
    if (draft === null) return;
    setDraft(null);
    const normalized = draft.trim().startsWith("#") ? draft.trim() : `#${draft.trim()}`;
    const color = parseCssColor(normalized);
    if (color) commitColor(toHexColor(color), alpha);
  };
  const commitAlpha = (next: number) => {
    setAlphaDraft(null);
    if (Number.isFinite(next)) commitColor(hex, Math.round(Math.max(0, Math.min(100, next))));
  };
  return (
    <div className={cn(FIELD_CLASS, disabled && "opacity-60")}>
      <Popover
        onOpenChange={(open) => {
          if (open) {
            openedHexRef.current = hex;
            openedValueRef.current = value;
            committedInPopoverRef.current = false;
            return;
          }
          if (picked === null) return;
          settlePreviewed(picked);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="grid h-full w-7 shrink-0 place-items-center disabled:cursor-not-allowed"
            disabled={disabled}
            title={label}
          >
            <span
              className="size-4 rounded-sm border border-border"
              style={{ background: alpha === 0 ? undefined : joinColor(hex, alpha) }}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-56 gap-2 p-2.5"
          onFocusOutside={(event) => event.preventDefault()}
        >
          <div className="text-ui-sm text-foreground-subtle">
            {t("browser.design.edit.pageColors")}
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {palette.map((color) => (
              <button
                key={color.name}
                type="button"
                aria-label={`${color.name} ${color.value}`}
                className={cn(
                  "size-6 rounded-md border border-border",
                  color.value.toLowerCase() === hex.toLowerCase() &&
                    "outline-2 outline-offset-2 outline-foreground",
                )}
                style={{ background: color.value }}
                title={`${color.name} ${color.value}`}
                onClick={() => {
                  if (picked !== null) settlePreviewed(color.value);
                  else commitColor(color.value, alpha);
                }}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-ui-sm text-foreground-subtle">
            {t("browser.design.edit.customColor")}
            <input
              aria-label={t("browser.design.edit.customColor")}
              className="h-6 flex-1 cursor-pointer rounded-md border border-border bg-transparent"
              type="color"
              value={(picked ?? hex).toLowerCase()}
              onChange={(event) => {
                const next = event.target.value.toUpperCase();
                setPicked(next);
                onPreview?.(joinColor(next, alpha === 0 ? 100 : alpha));
              }}
            />
          </label>
        </PopoverContent>
      </Popover>
      <input
        {...dataAttribute}
        aria-label={label}
        data-design-draft={draft !== null}
        className="h-full w-full min-w-0 bg-transparent font-mono uppercase outline-none disabled:cursor-not-allowed"
        disabled={disabled}
        spellCheck={false}
        value={draft ?? hex.replace(/^#/u, "")}
        onBlur={commitHex}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commitHex();
          if (event.key === "Escape") {
            hexCancelledRef.current = true;
            setDraft(null);
            event.currentTarget.blur();
          }
        }}
      />
      <span className="h-4 w-px shrink-0 bg-border" />
      <input
        aria-label={t("browser.design.edit.opacity")}
        data-design-alpha={
          dataAttribute["data-design-field"] ?? dataAttribute["data-design-variable"]
        }
        data-design-draft={alphaDraft !== null}
        className="h-full w-9 shrink-0 bg-transparent pl-1.5 text-right tabular-nums outline-none disabled:cursor-not-allowed"
        disabled={disabled}
        inputMode="numeric"
        value={alphaDraft ?? String(alpha)}
        onBlur={() => {
          if (alphaCancelledRef.current) {
            alphaCancelledRef.current = false;
            return;
          }
          if (alphaDraft !== null) commitAlpha(Number.parseFloat(alphaDraft));
        }}
        onChange={(event) => setAlphaDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            commitAlpha(alpha + (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1));
          } else if (event.key === "Enter" && alphaDraft !== null) {
            commitAlpha(Number.parseFloat(alphaDraft));
          } else if (event.key === "Escape") {
            alphaCancelledRef.current = true;
            setAlphaDraft(null);
            event.currentTarget.blur();
          }
        }}
      />
      <span className="shrink-0 pr-2 pl-0.5 text-foreground-subtle">%</span>
    </div>
  );
}

export function AlignButtons({
  disabled,
  onCommit,
  t,
  value,
}: {
  disabled?: boolean;
  onCommit: (value: string) => void;
  t: Translate;
  value: string;
}) {
  const items = [
    ["left", <AlignLeft key="l" className="size-3.5" />],
    ["center", <AlignCenter key="c" className="size-3.5" />],
    ["right", <AlignRight key="r" className="size-3.5" />],
  ] as const;
  return (
    <div className="grid h-7 grid-cols-3 rounded-md bg-input p-0.5">
      {items.map(([align, icon]) => (
        <Button
          key={align}
          type="button"
          size="icon-sm"
          variant="ghost"
          className={cn(
            "h-full w-full rounded-sm",
            value === align && "bg-background shadow-xs hover:bg-background",
          )}
          aria-label={t(`browser.design.edit.align.${align}`)}
          aria-pressed={value === align}
          data-design-align={align}
          disabled={disabled}
          title={t(`browser.design.edit.align.${align}`)}
          onClick={() => {
            if (value !== align) onCommit(align);
          }}
        >
          {icon}
        </Button>
      ))}
    </div>
  );
}
