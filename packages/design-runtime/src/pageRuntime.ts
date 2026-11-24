import type {
  DesignInteractionMode,
  DesignPageInfo,
  DesignPageSignals,
  DesignRuntimeCommand,
  DesignRuntimeEvent,
  DesignRuntimeReply,
  DesignSelectedElement,
  DesignSourcePath,
  PageElementRect,
} from "./contract.js";
import type { ElementInspector } from "./elementInspector.js";
import type { DesignOverlayController } from "./pageRuntimeOverlay.js";
import type { DesignStageController } from "./pageRuntimeStage.js";
import type { DesignStyleController } from "./pageRuntimeStyle.js";

// 注入 guest 页面的设计运行时：经 `.toString()` 序列化执行，函数体必须自包含。
// 页面状态（选中框、预览）只是投影：选中集合、样式改动、CSS 变量、当前方案的 owner 是宿主，页面刷新后由宿主重新推送。

export interface DesignRuntimeInstallOptions {
  version: string;
  /** postMessage 信封上的命名空间键；preload 只转发带这个键的消息 */
  bridgeKey: string;
  maxCssVariables: number;
  runtimeAttr: string;
  activeVariantAttr: string;
}

export function installDesignRuntime(
  options: DesignRuntimeInstallOptions,
  inspector: ElementInspector,
  readSignals: (maxCount: number) => DesignPageSignals,
  createStage: (
    runtimeAttr: string,
    onStageChanged: (stageBackdrop: boolean) => void,
  ) => DesignStageController,
  createOverlay: (runtimeAttr: string) => DesignOverlayController,
  createStyle: (
    runtimeAttr: string,
    activeVariantAttr: string,
    queryOne: (selector: string) => Element | null,
    scheduleLayout: () => void,
  ) => DesignStyleController,
): DesignRuntimeReply<DesignPageInfo> {
  const stateKey = "__tcodeDesignRuntime";
  type RuntimeHandle = {
    version: string;
    run: (command: DesignRuntimeCommand) => DesignRuntimeReply;
  };
  const globals = window as unknown as Record<string, RuntimeHandle | undefined>;
  const existing = globals[stateKey];
  if (existing?.version === options.version) {
    return existing.run({ type: "read-info" }) as DesignRuntimeReply<DesignPageInfo>;
  }
  existing?.run({ type: "dispose" });

  // 页面 → 宿主：发给自己窗口，固定 preload 在隔离世界里收下并转给宿主。
  const emit = (event: DesignRuntimeEvent) => {
    window.postMessage({ [options.bridgeKey]: 1, events: [event] }, "*");
  };

  const overlay = createOverlay(options.runtimeAttr);
  const stage = createStage(options.runtimeAttr, (stageBackdrop) => {
    emit({ type: "stage-changed", stageBackdrop });
  });

  let mode: DesignInteractionMode = "off";
  let hovered: Element | null = null;
  /** 选中集合，最后一个是主选中（属性面板显示它的值） */
  let selected: Element[] = [];
  const primary = () => selected[selected.length - 1] ?? null;
  let currentSlide = 0;
  let layoutFrame = 0;
  // 每份文档装一次运行时：同地址刷新或从 BFCache 恢复时换一个新令牌。
  const newDocumentToken = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let documentToken = newDocumentToken();
  const handlePageHide = () => {
    documentToken = newDocumentToken();
  };

  const queryOne = (selector: string) => {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  };
  const slides = () => Array.from(document.querySelectorAll("section.slide"));
  const readCurrentSlide = (list: Element[]) => {
    const middle = window.innerHeight / 2;
    const index = list.findIndex((slide) => {
      const rect = slide.getBoundingClientRect();
      return rect.top <= middle && rect.bottom > middle;
    });
    return index >= 0 ? index : currentSlide;
  };

  const layout = () => {
    layoutFrame = 0;
    selected = overlay.render(mode, hovered, selected);
    const list = slides();
    const slideIndex = readCurrentSlide(list);
    if (list.length > 0 && slideIndex !== currentSlide) {
      currentSlide = slideIndex;
      emit({ type: "slide-changed", index: slideIndex, count: list.length });
    }
  };
  const scheduleLayout = () => {
    if (!layoutFrame) layoutFrame = window.requestAnimationFrame(layout);
  };

  const isOwnElement = (element: Element) => element.hasAttribute(options.runtimeAttr);
  const sourceChildren = (parent: Element) =>
    Array.from(parent.children).filter((child) => !isOwnElement(child));

  // 元素在源码里的位置：从 <html> 往下每级的标签、序号、兄弟数（运行时自己的节点不算）。
  const sourcePath = (element: Element): DesignSourcePath => {
    const steps: DesignSourcePath["steps"] = [];
    let node: Element = element;
    while (node !== document.documentElement) {
      const parent = node.parentElement;
      if (!parent) {
        steps.unshift({ tag: "#detached", index: -1, siblings: -1 });
        break;
      }
      const children = sourceChildren(parent);
      steps.unshift({
        tag: node.tagName.toLowerCase(),
        index: children.indexOf(node),
        siblings: children.length,
      });
      node = parent;
    }
    return { steps, id: element.getAttribute("id"), className: element.getAttribute("class") };
  };

  const describe = (element: Element): DesignSelectedElement => {
    const rect = element.getBoundingClientRect();
    return {
      element: inspector.collectElement(element),
      editable: inspector.readEditableValues(element),
      kind: inspector.classifyElement(element),
      source: sourcePath(element),
      size: { width: Math.round(rect.width), height: Math.round(rect.height) },
      styleAttribute: element.getAttribute("style"),
    };
  };
  const reportSelection = () => {
    emit({ type: "selection-changed", selections: selected.map(describe) });
    scheduleLayout();
  };
  const setSelected = (next: Element[]) => {
    selected = next;
    reportSelection();
  };

  const handleMouseMove = (event: MouseEvent) => {
    if (mode === "off" || overlay.isOwnNode(event.target) || !(event.target instanceof Element)) {
      return;
    }
    hovered = !event.altKey && stage.isPageBackdrop(event.target) ? null : event.target;
    scheduleLayout();
  };
  const meaningfulTarget = (target: Element) =>
    target.closest("button,a,[role=button],label,summary") ?? target;
  const handleClick = (event: MouseEvent) => {
    if (mode === "off" || !(event.target instanceof Element) || overlay.isOwnNode(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const target = meaningfulTarget(event.target);
    if (!event.altKey && stage.isPageBackdrop(target)) return;
    if (event.shiftKey) {
      setSelected(
        selected.includes(target)
          ? selected.filter((element) => element !== target)
          : [...selected, target],
      );
      return;
    }
    setSelected([target]);
  };
  const handleMouseDown = (event: MouseEvent) => {
    if (mode === "off" || !(event.target instanceof Element) || overlay.isOwnNode(event.target)) {
      return;
    }
    event.preventDefault();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (mode === "off" || event.key !== "Escape") return;
    event.preventDefault();
    setMode("off");
    emit({ type: "mode-changed", mode: "off" });
  };
  const setMode = (next: DesignInteractionMode) => {
    mode = next;
    document.documentElement.style.cursor = next === "off" ? "" : "crosshair";
    if (next === "off") hovered = null;
    scheduleLayout();
  };

  const style = createStyle(
    options.runtimeAttr,
    options.activeVariantAttr,
    queryOne,
    scheduleLayout,
  );

  const readInfo = (): DesignPageInfo => {
    const list = slides();
    currentSlide = readCurrentSlide(list);
    const signals = readSignals(options.maxCssVariables);
    return {
      pageUrl: location.href,
      pageTitle: document.title,
      isDesignDocument: signals.isDesignDocument,
      variants: signals.variants,
      activeVariant: style.getActiveVariant(),
      slideCount: list.length,
      currentSlide,
      cssVariables: style.readCssVariables(signals.cssVariableNames),
      stageBackdrop: (stage.updateStage(), stage.isStage()),
    };
  };

  const locateForCapture = (selector: string): PageElementRect | null => {
    const element = queryOne(selector);
    if (!element) return null;
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
    overlay.setCaptureHidden(true);
    const box = element.getBoundingClientRect();
    if (inspector.isTextEditable(element)) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      if (text.width > 0 && text.height > 0 && text.width < box.width * 0.8) {
        const pad = 8;
        const left = Math.max(box.left, text.left - pad);
        const top = Math.max(box.top, text.top - pad);
        const right = Math.min(box.right, text.right + pad);
        const bottom = Math.min(box.bottom, text.bottom + pad);
        return { x: left, y: top, width: right - left, height: bottom - top };
      }
    }
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  };

  const observer = new MutationObserver(scheduleLayout);
  const dispose = () => {
    setMode("off");
    style.dispose();
    observer.disconnect();
    stage.dispose();
    window.removeEventListener("resize", stage.handleStageResize);
    if (layoutFrame) window.cancelAnimationFrame(layoutFrame);
    document.removeEventListener("mousemove", handleMouseMove, true);
    document.removeEventListener("click", handleClick, true);
    document.removeEventListener("mousedown", handleMouseDown, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    window.removeEventListener("scroll", scheduleLayout, true);
    window.removeEventListener("resize", scheduleLayout);
    window.removeEventListener("pagehide", handlePageHide);
    document.documentElement.style.cursor = "";
    overlay.dispose();
    delete globals[stateKey];
  };

  const run = (command: DesignRuntimeCommand): DesignRuntimeReply => {
    switch (command.type) {
      case "set-mode":
        setMode(command.mode);
        return { ok: true, result: null };
      case "set-selection": {
        const elements = command.selectors
          .map(queryOne)
          .filter((element): element is Element => element !== null);
        setSelected(elements);
        return { ok: true, result: null };
      }
      case "set-element-style":
        return { ok: true, result: style.setElementStyle(command.selector, command.style) };
      case "set-element-properties":
        return {
          ok: true,
          result: style.setElementProperties(command.selector, command.styles),
        };
      case "set-element-text":
        return { ok: true, result: style.setElementText(command.selector, command.text) };
      case "select-parent": {
        const current = primary();
        const parent = current?.parentElement;
        if (
          !current ||
          !parent ||
          parent === document.documentElement ||
          current === document.body
        ) {
          return { ok: true, result: false };
        }
        setSelected([...selected.slice(0, -1).filter((element) => element !== parent), parent]);
        return { ok: true, result: true };
      }
      case "set-css-variables":
        style.setCssVariables(command.values);
        return { ok: true, result: null };
      case "set-variant":
        style.setVariant(command.variant);
        return { ok: true, result: null };
      case "go-to-slide": {
        const target = slides()[command.index];
        target?.scrollIntoView({ block: "start" });
        return { ok: true, result: Boolean(target) };
      }
      case "locate-for-capture":
        return { ok: true, result: locateForCapture(command.selector) };
      case "end-capture":
        overlay.setCaptureHidden(false);
        scheduleLayout();
        return { ok: true, result: null };
      case "read-info":
        return { ok: true, result: readInfo() };
      case "read-document-token":
        return { ok: true, result: documentToken };
      case "dispose":
        dispose();
        return { ok: true, result: null };
      default:
        return { ok: false, reason: "invalid" };
    }
  };

  document.addEventListener("mousemove", handleMouseMove, true);
  document.addEventListener("click", handleClick, true);
  document.addEventListener("mousedown", handleMouseDown, true);
  document.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("scroll", scheduleLayout, { capture: true, passive: true });
  window.addEventListener("resize", scheduleLayout);
  window.addEventListener("resize", stage.handleStageResize);
  window.addEventListener("pagehide", handlePageHide);
  observer.observe(document.documentElement, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  globals[stateKey] = { version: options.version, run };
  return { ok: true, result: readInfo() };
}
