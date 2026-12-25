import assert from "node:assert/strict";
import { register } from "node:module";
import test, { after } from "node:test";
import { act, createElement } from "react";
import type {
  TurnHeaderRow,
  V4ConversationFileChangesResult,
} from "@tcode/shared/tcode-protocol-v4";
import type { ConversationRowRenderContext } from "@/v4/conversationRowContext.js";

type JSDOMConstructor = new (
  html: string,
  options?: { pretendToBeVisual?: boolean },
) => { window: Window & typeof globalThis };
const jsdomModuleName = "jsdom";
const { JSDOM } = (await import(jsdomModuleName)) as { JSDOM: JSDOMConstructor };
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  Event: dom.window.Event,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
  if (/\\.(png|svg|jpe?g|webp|gif)$/.test(url)) {
    return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,";' };
  }
  if (url.endsWith(".css")) {
    return { format: "module", shortCircuit: true, source: "export {};" };
  }
  return nextLoad(url, context);
}`,
  )}`,
);

const { createRoot } = await import("react-dom/client");
const { ConversationFileSummaryPanel } = await import("@/v4/ConversationFileSummaryPanel.js");
const { TCodeIntlProvider } = await import("@/i18n/IntlProvider.js");
const { TooltipProvider } = await import("@/components/ui/tooltip.js");

after(() => {
  dom.window.close();
});

function header(overrides: Partial<TurnHeaderRow> = {}): TurnHeaderRow {
  return {
    rowId: 10,
    turnId: "turn-1",
    entityId: "message-1",
    createdAt: 1_000,
    createdAtSeq: 1,
    kind: "turnHeader",
    origin: "userInput",
    executionKind: "agent",
    state: "completedSuccess",
    startedAt: 1_000,
    endedAt: 2_000,
    fileChanges: {
      version: 2,
      files: 2,
      additions: 3,
      deletions: 2,
      state: "active",
    },
    ...overrides,
  };
}

function context(
  overrides: Partial<ConversationRowRenderContext> = {},
): ConversationRowRenderContext {
  return {
    workspacePath: "/repo",
    workspaceIdentity: "remote:ssh:dev:/repo",
    workspaceRemoteSessionId: "remote-session-1",
    logEpoch: "epoch-1",
    sessionId: "session-1",
    theme: "light",
    ...overrides,
  } as ConversationRowRenderContext;
}

const FILE_CHANGES: V4ConversationFileChangesResult = {
  files: 2,
  additions: 3,
  deletions: 2,
  items: [
    {
      path: "src/a.ts",
      additions: 2,
      deletions: 1,
      writeCount: 1,
      toolNames: ["Edit"],
      patches: [
        {
          oldStart: 1,
          oldLines: 1,
          newStart: 1,
          newLines: 2,
          lines: ["-old", "+new", "+line"],
        },
      ],
    },
    {
      path: "src/missing.ts",
      additions: 1,
      deletions: 1,
      writeCount: 1,
      toolNames: ["Edit"],
      patches: [],
    },
  ],
};

async function renderSummary(
  props: {
    header?: TurnHeaderRow;
    context?: ConversationRowRenderContext;
  } = {},
) {
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        TooltipProvider,
        null,
        createElement(TCodeIntlProvider, {
          initialLocale: "en-US",
          children: createElement(ConversationFileSummaryPanel, {
            variant: "capsule",
            header: props.header ?? header(),
            context: props.context ?? context(),
          }),
        }),
      ),
    );
    await Promise.resolve();
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

test("查看全部变更绑定当前会话、消息与工作区身份，缺口项保留不可预览提示", async () => {
  const opened: unknown[] = [];
  const requests: unknown[] = [];
  const fetchFileChanges = async (
    target: unknown,
    options: unknown,
  ): Promise<V4ConversationFileChangesResult> => {
    requests.push({ target, options });
    return FILE_CHANGES;
  };
  const rendered = await renderSummary({
    context: context({
      fetchFileChanges: fetchFileChanges as never,
      onOpenCodeViewer: (source) => opened.push(source),
    }),
  });
  await flush();

  assert.deepEqual(requests, [
    {
      target: { rowId: 10, entityId: "message-1" },
      options: {
        cachePolicy: "terminal",
        fileChangesState: "active",
        fileChangesVersion: 2,
      },
    },
  ]);
  const viewAll = rendered.container.querySelector<HTMLButtonElement>(
    '[data-testid="status-git-view-all"]',
  );
  assert.ok(viewAll);
  assert.equal(viewAll.disabled, false);
  assert.match(
    rendered.container.textContent ?? "",
    /This diff preview is currently unavailable\./u,
  );
  assert.ok(rendered.container.querySelector('[data-checkpoint-missing-gap="true"]'));

  await act(async () => {
    viewAll.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(opened, [
    {
      type: "agent-turn-review",
      title: "Review",
      sessionId: "session-1",
      messageId: "message-1",
      workspacePath: "/repo",
      workspaceIdentity: "remote:ssh:dev:/repo",
      workspaceRemoteSessionId: "remote-session-1",
      items: [
        {
          path: "src/a.ts",
          patch: "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n-old\n+new\n+line",
          additions: 2,
          deletions: 1,
        },
        {
          path: "src/missing.ts",
          patch: "",
          additions: 1,
          deletions: 1,
        },
      ],
    },
  ]);
  await rendered.unmount();
});

test("没有可审阅 patch 时禁用查看全部，不生成仓库级 diff 来源", async () => {
  const opened: unknown[] = [];
  const rendered = await renderSummary({
    context: context({
      fetchFileChanges: async () => ({
        ...FILE_CHANGES,
        items: FILE_CHANGES.items.map((item) => ({ ...item, patches: [] })),
      }),
      onOpenCodeViewer: (source) => opened.push(source),
    }),
  });
  await flush();

  const viewAll = rendered.container.querySelector<HTMLButtonElement>(
    '[data-testid="status-git-view-all"]',
  );
  assert.ok(viewAll);
  assert.equal(viewAll.disabled, true);
  await act(async () => {
    viewAll.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(opened, []);
  assert.equal(
    rendered.container.querySelectorAll('[data-checkpoint-missing-gap="true"]').length,
    2,
  );
  await rendered.unmount();
});

test("读取明细失败保持入口禁用，重试成功后恢复可用", async () => {
  let attempt = 0;
  const rendered = await renderSummary({
    context: context({
      fetchFileChanges: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error("details unavailable");
        return FILE_CHANGES;
      },
      onOpenCodeViewer: () => {},
    }),
  });
  await flush();

  const viewAll = () =>
    rendered.container.querySelector<HTMLButtonElement>('[data-testid="status-git-view-all"]');
  assert.equal(viewAll()?.disabled, true);
  const retryButton = [...rendered.container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.includes("Retry"),
  );
  assert.ok(retryButton);

  await act(async () => {
    retryButton.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  await flush();
  assert.equal(attempt, 2);
  assert.equal(viewAll()?.disabled, false);
  await rendered.unmount();
});
