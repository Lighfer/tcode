import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { ConsecutiveSummaryGroup } from "../src/ToolCallBlocks/ToolSummaryRow.js";

function installDom(): { dom: JSDOM; restore: () => void } {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    pretendToBeVisual: true,
    url: "http://localhost/",
  });
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    SVGElement: dom.window.SVGElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    MutationObserver: dom.window.MutationObserver,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return {
    dom,
    restore: () => {
      for (const [key, descriptor] of previous) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          delete (globalThis as Record<string, unknown>)[key];
        }
      }
      dom.window.close();
    },
  };
}

async function renderOpenGroup(statisticsIcon?: ReturnType<typeof createElement>): Promise<{
  container: HTMLElement;
  cleanup: () => Promise<void>;
}> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        ConsecutiveSummaryGroup,
        {
          summary: createElement("span", null, "摘要"),
          statistics: "5 个工具调用",
          collapsedStatistics: "5 个工具调用",
          contentKey: "content-1",
          refreshVersion: 1,
          lastRowId: 10,
          hasActiveItem: false,
          statisticsIcon,
        },
        createElement(
          "div",
          { "data-testid": "tool-child" },
          createElement(
            "span",
            { "data-summary-leading-icon": true },
            createElement("svg", { "data-testid": "tool-leading-svg" }),
          ),
          createElement("svg", {
            "data-summary-leading-icon": true,
            "data-testid": "reasoning-leading-svg",
          }),
        ),
      ),
    );
  });
  const trigger = container.querySelector<HTMLElement>("[data-summary-group-trigger]");
  assert.ok(trigger, "应渲染分组触发器");
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

test("分组工具内容只隐藏直接的 SVG 前置图标，不误伤非 SVG 包装节点", async () => {
  const environment = installDom();
  try {
    const { container, cleanup } = await renderOpenGroup(
      createElement("span", { "data-testid": "custom-group-icon" }, "代表图标"),
    );
    try {
      const groupContent = container.querySelector<HTMLElement>(
        '[data-conversation-work-items="group"]',
      );
      assert.ok(groupContent, "展开后应渲染分组内容容器");
      assert.match(
        groupContent.className,
        /\[&_svg\[data-summary-leading-icon\]\]:hidden/u,
        "组内容必须保留仅匹配 svg[data-summary-leading-icon] 的隐藏选择器",
      );
      assert.doesNotMatch(groupContent.className, /\[&_svg\]:hidden/u);
      assert.doesNotMatch(groupContent.className, /\[&_\[data-summary-leading-icon\]\]:hidden/u);

      const toolWrapper = groupContent.querySelector<HTMLElement>(
        'span[data-summary-leading-icon="true"]',
      );
      assert.ok(toolWrapper, "工具图标包装节点不得被 React 条件渲染移除");
      assert.equal(toolWrapper.hidden, false);
      assert.ok(groupContent.querySelector('[data-testid="tool-leading-svg"]'));
      assert.ok(groupContent.querySelector('[data-testid="reasoning-leading-svg"]'));
    } finally {
      await cleanup();
    }
  } finally {
    environment.restore();
  }
});

test("分组代表图标渲染在组头图标槽中，未提供时回退默认 Brain 图标", async () => {
  const environment = installDom();
  try {
    const custom = await renderOpenGroup(
      createElement("span", { "data-testid": "custom-group-icon" }, "代表图标"),
    );
    try {
      const headerIcon = custom.container.querySelector<HTMLElement>("[data-summary-group-icon]");
      assert.ok(headerIcon, "应渲染组头图标槽");
      assert.ok(headerIcon.querySelector('[data-testid="custom-group-icon"]'));
      assert.equal(headerIcon.querySelector("[data-summary-leading-icon]"), null);
      assert.ok(
        !headerIcon.closest('[data-conversation-work-items="group"]'),
        "代表图标位于组头，不在会被隐藏的组内容中",
      );
    } finally {
      await custom.cleanup();
    }

    const fallback = await renderOpenGroup();
    try {
      const headerIcon = fallback.container.querySelector<HTMLElement>("[data-summary-group-icon]");
      assert.ok(headerIcon, "应渲染默认图标槽");
      const svg = headerIcon.querySelector("svg");
      assert.ok(svg, "默认图标应为 Brain SVG");
      assert.match(svg.getAttribute("class") ?? "", /lucide-brain/u);
    } finally {
      await fallback.cleanup();
    }
  } finally {
    environment.restore();
  }
});
