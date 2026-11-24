import type { DesignInteractionMode } from "./contract.js";

// 页面浮层控制器：经 `.toString()` 序列化后在 guest 页面执行，函数体必须自包含。

export interface DesignOverlayController {
  isOwnNode(node: EventTarget | null): boolean;
  render(mode: DesignInteractionMode, hovered: Element | null, selected: Element[]): Element[];
  setCaptureHidden(hidden: boolean): void;
  dispose(): void;
}

export function createDesignOverlay(runtimeAttr: string): DesignOverlayController {
  const host = document.createElement("div");
  host.setAttribute(runtimeAttr, "");
  Object.assign(host.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: "0",
    height: "0",
    zIndex: "2147483647",
    pointerEvents: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  const shadow = host.attachShadow({ mode: "closed" });
  const sheet = document.createElement("style");
  sheet.textContent = [
    ".box{position:fixed;box-sizing:border-box;border-radius:4px;pointer-events:none;display:none}",
    ".hover{border:2px solid #2563eb;background:rgba(37,99,235,.10)}",
    ".selected{border:2px solid #7c3aed;background:rgba(124,58,237,.08)}",
    // 多选时的序号：贴在选中框左上角外侧（放不下时放进框里），压在所有框上面，不会被后画的框盖住
    ".badge{position:fixed;display:none;z-index:2;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;",
    "border-radius:4px;background:#7c3aed;color:#fff;font:600 11px/18px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;",
    "text-align:center;white-space:nowrap;pointer-events:none}",
  ].join("");
  const createBox = (className: string) => {
    const box = document.createElement("div");
    box.className = `box ${className}`;
    shadow.append(box);
    return box;
  };
  shadow.append(sheet);
  const hoverBox = createBox("hover");
  const selectedBoxes: Array<{ box: HTMLElement; badge: HTMLElement }> = [];
  const selectedBox = (index: number) => {
    while (selectedBoxes.length <= index) {
      const badge = document.createElement("div");
      badge.className = "badge";
      shadow.append(badge);
      selectedBoxes.push({ box: createBox("selected"), badge });
    }
    return selectedBoxes[index]!;
  };
  document.documentElement.append(host);

  const placeBox = (box: HTMLElement, element: Element | null) => {
    const rect = element?.isConnected ? element.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      box.style.display = "none";
      return;
    }
    Object.assign(box.style, {
      display: "block",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  };

  const visibleRect = (element: Element | null) => {
    const rect = element?.isConnected ? element.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    if (
      rect.bottom < 0 ||
      rect.right < 0 ||
      rect.top > window.innerHeight ||
      rect.left > window.innerWidth
    ) {
      return null;
    }
    return rect;
  };

  return {
    isOwnNode: (node) => node === host,
    render: (mode, hovered, selected) => {
      placeBox(hoverBox, mode === "off" ? null : hovered);
      const showBoxes = mode === "select";
      const connected = selected.filter((element) => element.isConnected);
      for (let index = 0; index < Math.max(connected.length, selectedBoxes.length); index += 1) {
        const { box, badge } = selectedBox(index);
        const element = showBoxes ? (connected[index] ?? null) : null;
        placeBox(box, element);
        const rect = connected.length > 1 ? visibleRect(element) : null;
        badge.style.display = rect ? "block" : "none";
        if (rect) {
          badge.textContent = String(index + 1);
          const outside = rect.top >= 20;
          Object.assign(badge.style, {
            left: `${Math.max(0, rect.left)}px`,
            top: `${outside ? rect.top - 20 : rect.top + 2}px`,
          });
        }
      }
      return connected;
    },
    setCaptureHidden: (hidden) => {
      host.style.display = hidden ? "none" : "";
    },
    dispose: () => {
      host.remove();
    },
  };
}
