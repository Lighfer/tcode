import { useRef, useState, type ReactNode } from "react";
import { Blend, Scan, Type } from "lucide-react";
import type { DesignTweakControl } from "@tcode/design-runtime";
import { TID_BROWSER_DESIGN_SOURCE_STATUS } from "@tcode/shared";
import {
  AlignButtons,
  ColorField,
  NumberField,
  type PaletteColor,
  type Translate,
} from "@/browser-use/BrowserDesignFields.js";
import { splitColor, type DesignStyleProperty } from "@/browser-use/browserDesignProperties.js";
import type { BrowserDesignModeController } from "@/browser-use/useBrowserDesignMode.js";
import { cn } from "@/components/lib/utils.js";

const TEXT_KINDS = new Set(["heading", "text", "link", "button"]);
const TEXT_FILL_KINDS = new Set(["heading", "text", "link"]);
const WEIGHTS = ["300", "400", "500", "600", "700", "800"] as const;

const px = (value: string) => Math.round(Number.parseFloat(value) || 0);

/** 页面 :root 里的颜色变量 + 黑白；色名用变量名去掉 -- */
export function buildDesignInspectorPalette(
  controls: readonly DesignTweakControl[],
): PaletteColor[] {
  const colors = controls
    .filter((control) => control.type === "color")
    .map((control) => ({
      name: control.id.replace(/^--/u, ""),
      value: splitColor(String(control.value)).hex.toUpperCase(),
    }));
  for (const [name, value] of [
    ["white", "#FFFFFF"],
    ["black", "#000000"],
  ] as const) {
    if (!colors.some((color) => color.value === value)) colors.push({ name, value });
  }
  return colors.slice(0, 12);
}

function Section({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="flex flex-col gap-2 border-b border-border px-3 pt-3 pb-3.5 last:border-b-0 @max-[720px]/browser-canvas:px-2">
      <h3 className="text-ui-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function DesignSourceStatus({
  design,
  t,
}: {
  design: BrowserDesignModeController;
  t: Translate;
}) {
  const message = !design.canWriteSource
    ? t("browser.design.source.pageUnavailable")
    : design.sourceUnreadable
      ? t("browser.design.source.unreadable")
      : design.writable === false
        ? t("browser.design.source.notMatched")
        : null;
  return (
    <p
      className={cn("px-3 text-ui-xs text-warning", message ? "py-2" : "hidden")}
      data-testid={TID_BROWSER_DESIGN_SOURCE_STATUS}
      data-writable={design.canWriteSource && design.writable === true}
    >
      {message}
    </p>
  );
}

function TextContentField({
  label,
  onCommit,
  value,
}: {
  label: string;
  onCommit: (value: string) => void;
  value: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelledRef = useRef(false);
  const commit = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    if (draft === null) return;
    setDraft(null);
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      aria-label={label}
      className="h-7 w-full min-w-0 rounded-md border border-input-border bg-input px-2 text-ui-sm outline-none hover:border-input-border-hover focus:border-input-border-focused focus:bg-input-focused"
      data-design-draft={draft !== null}
      data-design-field="text"
      placeholder={label}
      value={draft ?? value}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit();
        if (event.key === "Escape") {
          cancelledRef.current = true;
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export function DesignElementProperties({
  design,
  palette,
  t,
}: {
  design: BrowserDesignModeController;
  palette: readonly PaletteColor[];
  t: Translate;
}) {
  const primary = design.selections.at(-1);
  if (!primary) return null;
  const values = primary.editable;
  const disabled = design.writable !== true;
  const preview = (property: DesignStyleProperty) => (value: string) =>
    design.previewStyle(property, value);
  const commit = (property: DesignStyleProperty) => (value: string) =>
    void design.commitStyle(property, value);
  const pxField = (property: DesignStyleProperty, value: number) => ({
    dataAttribute: { "data-design-field": property },
    disabled,
    value,
    onPreview: (next: number) => preview(property)(`${next}px`),
    onCommit: (next: number) => commit(property)(`${next}px`),
  });
  const padding = values.padding.split(/\s+/u).map(px);
  const setPadding = (index: number) => (next: number) => {
    const sides = [0, 1, 2, 3].map((side) => padding[side] ?? 0);
    sides[index] = next;
    return sides.map((side) => `${side}px`).join(" ");
  };
  const hasText = TEXT_KINDS.has(primary.kind) || values.text !== null;
  const fillProperty: DesignStyleProperty = TEXT_FILL_KINDS.has(primary.kind)
    ? "color"
    : "background";
  return (
    <>
      <Section title={t("browser.design.inspector.layout")}>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ["W", "width", primary.size.width],
              ["H", "height", primary.size.height],
            ] as const
          ).map(([prefix, key, value]) => (
            <div
              key={key}
              className="flex h-7 items-center rounded-md bg-input text-ui-sm text-foreground-subtle"
              title={t(`browser.design.inspector.${key}`)}
            >
              <span className="w-6 text-center">{prefix}</span>
              <span className="tabular-nums" data-design-size={key}>
                {value}
              </span>
            </div>
          ))}
          {(
            [
              ["paddingTop", 0, "↑"],
              ["paddingRight", 1, "→"],
              ["paddingBottom", 2, "↓"],
              ["paddingLeft", 3, "←"],
            ] as const
          ).map(([key, index, prefix]) => (
            <NumberField
              key={key}
              dataAttribute={{ "data-design-field": key }}
              disabled={disabled}
              label={t(`browser.design.edit.${key}`)}
              prefix={prefix}
              value={padding[index] ?? 0}
              onCommit={(next) => commit("padding")(setPadding(index)(next))}
              onPreview={(next) => preview("padding")(setPadding(index)(next))}
            />
          ))}
        </div>
      </Section>
      <Section title={t("browser.design.edit.appearance")}>
        <div className="grid grid-cols-2 gap-1.5">
          <NumberField
            dataAttribute={{ "data-design-field": "opacity" }}
            disabled={disabled}
            label={t("browser.design.edit.opacity")}
            max={100}
            prefix={<Blend className="size-3.5" />}
            suffix="%"
            value={Math.round((Number.parseFloat(values.opacity) || 0) * 100)}
            onCommit={(next) => commit("opacity")(String(next / 100))}
            onPreview={(next) => preview("opacity")(String(next / 100))}
          />
          <NumberField
            {...pxField("borderRadius", px(values.borderRadius))}
            label={t("browser.design.edit.borderRadius")}
            prefix={<Scan className="size-3.5" />}
          />
        </div>
      </Section>
      {hasText ? (
        <Section title={t("browser.design.edit.typography")}>
          {design.textWritable ? (
            <TextContentField
              key={primary.element.selector}
              label={t("browser.design.edit.content")}
              value={values.text ?? ""}
              onCommit={(text) => void design.commitText(text)}
            />
          ) : null}
          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label={t("browser.design.edit.fontWeight")}
              className="h-7 min-w-0 rounded-md border border-input-border bg-input px-1.5 text-ui-sm hover:border-input-border-hover disabled:opacity-60"
              data-design-field="fontWeight"
              disabled={disabled}
              value={String(Math.round(Number(values.fontWeight) / 100) * 100)}
              onChange={(event) => commit("fontWeight")(event.target.value)}
            >
              {WEIGHTS.map((weight) => (
                <option key={weight} value={weight}>
                  {t(`browser.design.edit.weight.${weight}`)}
                </option>
              ))}
            </select>
            <NumberField
              {...pxField("fontSize", px(values.fontSize))}
              label={t("browser.design.edit.fontSize")}
              min={1}
              prefix={<Type className="size-3.5" />}
            />
          </div>
          <AlignButtons
            disabled={disabled}
            t={t}
            value={values.textAlign}
            onCommit={commit("textAlign")}
          />
          {fillProperty === "background" ? (
            <ColorField
              dataAttribute={{ "data-design-field": "color" }}
              disabled={disabled}
              label={t("browser.design.edit.color")}
              palette={palette}
              t={t}
              value={values.color}
              onCommit={commit("color")}
              onPreview={preview("color")}
            />
          ) : null}
        </Section>
      ) : null}
      <Section title={t("browser.design.edit.fill")}>
        <ColorField
          dataAttribute={{ "data-design-field": fillProperty }}
          disabled={disabled}
          label={t(
            fillProperty === "color"
              ? "browser.design.edit.color"
              : "browser.design.edit.background",
          )}
          palette={palette}
          t={t}
          value={values[fillProperty]}
          onCommit={commit(fillProperty)}
          onPreview={preview(fillProperty)}
        />
      </Section>
    </>
  );
}

export function DesignPageVariables({
  design,
  palette,
  t,
}: {
  design: BrowserDesignModeController;
  palette: readonly PaletteColor[];
  t: Translate;
}) {
  const disabled = !design.canWriteSource;
  return (
    <Section title={t("browser.design.variables")}>
      {design.tweakControls.length === 0 ? (
        <p className="text-ui-xs text-foreground-subtle">{t("browser.design.variables.empty")}</p>
      ) : (
        design.tweakControls.map((control) => {
          const preview = design.variablePreview[control.id];
          const name = control.id.replace(/^--/u, "");
          return (
            <div key={control.id} className="flex flex-col gap-1">
              <span
                className="truncate font-mono text-ui-xs text-foreground-subtle"
                title={control.id}
              >
                {name}
              </span>
              {control.type === "color" ? (
                <ColorField
                  dataAttribute={{ "data-design-variable": control.id }}
                  disabled={disabled}
                  label={name}
                  palette={palette}
                  t={t}
                  value={preview ?? String(control.value)}
                  onCommit={(value) => void design.commitVariable(control.id, value)}
                  onPreview={(value) => design.previewVariable(control.id, value)}
                />
              ) : (
                <NumberField
                  dataAttribute={{ "data-design-variable": control.id }}
                  disabled={disabled}
                  label={name}
                  min={Number.NEGATIVE_INFINITY}
                  step={control.step}
                  suffix={control.unit}
                  value={preview === undefined ? control.value : Number.parseFloat(preview)}
                  onCommit={(value) => void design.commitVariable(control.id, value)}
                  onPreview={(value) => design.previewVariable(control.id, value)}
                />
              )}
            </div>
          );
        })
      )}
    </Section>
  );
}
