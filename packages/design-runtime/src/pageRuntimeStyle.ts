import type { DesignCssVariable } from "./contract.js";

export interface DesignStyleController {
  setElementStyle(selector: string, style: string | null): boolean;
  setElementProperties(selector: string, styles: Record<string, string>): boolean;
  setElementText(selector: string, text: string): boolean;
  readCssVariables(names: readonly string[]): DesignCssVariable[];
  setCssVariables(values: Record<string, string>): void;
  setVariant(variant: string | null): void;
  getActiveVariant(): string | null;
  dispose(): void;
}

/**
 * 封装页面内联样式、CSS 变量覆盖与设计方案预览切换；随主运行时 `.toString()` 序列化，体内部禁止引用模块外符号。
 */
export function createDesignStyleController(
  runtimeAttr: string,
  activeVariantAttr: string,
  queryOne: (selector: string) => Element | null,
  scheduleLayout: () => void,
): DesignStyleController {
  // 被覆盖前页面自己的内联值：撤销时原样恢复（含 !important），原本没有才删。
  const cssVariableOriginals = new Map<string, { value: string; priority: string } | null>();
  let variantStyle: HTMLStyleElement | null = null;
  let activeVariant: string | null = null;

  const setElementStyle = (selector: string, style: string | null) => {
    const element = queryOne(selector);
    if (!(element instanceof HTMLElement)) return false;
    if (style === null || style === "") element.removeAttribute("style");
    else element.setAttribute("style", style);
    scheduleLayout();
    return true;
  };

  const setElementProperties = (selector: string, styles: Record<string, string>) => {
    const element = queryOne(selector);
    if (!(element instanceof HTMLElement)) return false;
    // 与 sourceEdit 的 RELATED_STYLE_PROPERTIES 保持同一映射；此函数随运行时序列化注入，不能 import。
    const related: Record<string, readonly string[]> = {
      "background-color": ["background"],
      "font-size": ["font"],
      "font-weight": ["font"],
      padding: ["padding-top", "padding-right", "padding-bottom", "padding-left"],
      "border-radius": [
        "border-top-left-radius",
        "border-top-right-radius",
        "border-bottom-right-radius",
        "border-bottom-left-radius",
      ],
    };
    for (const [property, value] of Object.entries(styles)) {
      const important = [property, ...(related[property] ?? [])].some(
        (name) => element.style.getPropertyPriority(name) === "important",
      );
      element.style.setProperty(property, value, important ? "important" : "");
    }
    scheduleLayout();
    return true;
  };

  const setElementText = (selector: string, text: string) => {
    const element = queryOne(selector);
    if (!(element instanceof HTMLElement)) return false;
    if (element.textContent !== text) element.textContent = text;
    scheduleLayout();
    return true;
  };

  const readCssVariables = (names: readonly string[]): DesignCssVariable[] => {
    const computed = window.getComputedStyle(document.documentElement);
    return names.map((name) => ({ name, value: computed.getPropertyValue(name).trim() }));
  };

  const setCssVariables = (values: Record<string, string>) => {
    const rootStyle = document.documentElement.style;
    for (const [name, original] of cssVariableOriginals) {
      if (name in values) continue;
      if (original) rootStyle.setProperty(name, original.value, original.priority);
      else rootStyle.removeProperty(name);
      cssVariableOriginals.delete(name);
    }
    for (const [name, value] of Object.entries(values)) {
      if (!name.startsWith("--")) continue;
      if (!cssVariableOriginals.has(name)) {
        const existingVar = rootStyle.getPropertyValue(name);
        cssVariableOriginals.set(
          name,
          existingVar
            ? { value: existingVar, priority: rootStyle.getPropertyPriority(name) }
            : null,
        );
      }
      rootStyle.setProperty(name, value, cssVariableOriginals.get(name)?.priority ?? "");
    }
    scheduleLayout();
  };

  const setVariant = (variant: string | null) => {
    variantStyle?.remove();
    variantStyle = null;
    activeVariant = variant;
    if (variant === null) {
      document.documentElement.removeAttribute(activeVariantAttr);
    } else {
      variantStyle = document.createElement("style");
      variantStyle.setAttribute(runtimeAttr, "variant");
      variantStyle.textContent = `body [data-variant]:not([data-variant="${CSS.escape(variant)}"]){display:none !important}`;
      document.head.append(variantStyle);
      document.documentElement.setAttribute(activeVariantAttr, variant);
    }
    scheduleLayout();
  };

  const dispose = () => {
    setCssVariables({});
    setVariant(null);
  };

  return {
    setElementStyle,
    setElementProperties,
    setElementText,
    readCssVariables,
    setCssVariables,
    setVariant,
    getActiveVariant: () => activeVariant,
    dispose,
  };
}
