import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { StrictMode, act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { GitDiffResult } from "@tcode/shared";
import type { GitPaneFileChange } from "../src/hooks/useGitRepository.js";
import { toggleGitPaneExpandedPath } from "../src/GitPane/diffLoadState.js";
import {
  useGitPaneDiffLoader,
  type GitPaneDiffLoader,
  type GitPaneDiffLoaderOptions,
} from "../src/GitPane/useGitPaneDiffLoader.js";

function installDom(): () => void {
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
    Element: dom.window.Element,
    Node: dom.window.Node,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return () => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
    dom.window.close();
  };
}

function makeChange(path: string): GitPaneFileChange {
  return { path, diff: null } as unknown as GitPaneFileChange;
}

function DiffLoaderProbe({
  loaderRef,
  options,
}: {
  loaderRef: { current: GitPaneDiffLoader | null };
  options: GitPaneDiffLoaderOptions;
}) {
  loaderRef.current = useGitPaneDiffLoader(options);
  return null;
}

function createLoaderHarness(overrides: Partial<GitPaneDiffLoaderOptions> = {}) {
  const loaderRef: { current: GitPaneDiffLoader | null } = { current: null };
  const calls: string[] = [];
  const changes = overrides.changes ?? [makeChange("src/a.ts"), makeChange("src/b.ts")];
  let currentOptions: GitPaneDiffLoaderOptions = {
    workspacePath: "C:/workspace",
    revision: 1,
    sourceId: "unstaged",
    changes,
    findQuery: "",
    getDiff: (request) => {
      calls.push(request.path);
      return Promise.reject(new Error("persistent git failure"));
    },
    logger: { debug: () => {}, warn: () => {} },
    ...overrides,
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  return {
    loaderRef,
    calls,
    changes,
    render: (nextOptions?: Partial<GitPaneDiffLoaderOptions>) => {
      if (nextOptions) currentOptions = { ...currentOptions, ...nextOptions };
      return act(async () => {
        root.render(createElement(DiffLoaderProbe, { loaderRef, options: currentOptions }));
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

async function flushAsyncWork(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

test("GitPane diff 持续失败时自动加载只请求一次，重新展开才允许再次尝试", async () => {
  const restore = installDom();
  const harness = createLoaderHarness();
  try {
    await harness.render();
    await act(async () => {
      harness.loaderRef.current!.setExpandedPaths((current) =>
        toggleGitPaneExpandedPath(current, "src/a.ts", true),
      );
    });
    await flushAsyncWork();

    assert.deepEqual(harness.calls, ["src/a.ts"], "展开后只自动加载一次");
    const failedState = harness.loaderRef.current!.diffStateByKey["unstaged:src/a.ts"];
    assert.equal(failedState?.failed, true);
    assert.equal(failedState?.loading, false);
    assert.equal(failedState?.diff?.availability, "unavailable");

    await flushAsyncWork();
    assert.deepEqual(harness.calls, ["src/a.ts"], "失败状态更新不得触发自动无限重试");

    await act(async () => {
      harness.loaderRef.current!.setExpandedPaths(new Set());
    });
    await act(async () => {
      const loader = harness.loaderRef.current!;
      loader.setExpandedPaths((current) => toggleGitPaneExpandedPath(current, "src/a.ts", true));
      loader.loadDiffForChange(harness.changes[0]!, "unstaged");
    });
    await flushAsyncWork();
    assert.deepEqual(harness.calls, ["src/a.ts", "src/a.ts"], "折叠再展开后应允许重试一次");

    await flushAsyncWork();
    assert.deepEqual(harness.calls, ["src/a.ts", "src/a.ts"], "重试失败后仍不得自动循环");
  } finally {
    await harness.unmount();
    restore();
  }
});

test("GitPane diff 查找模式下持续失败也只请求每个文件一次", async () => {
  const restore = installDom();
  const harness = createLoaderHarness({ findQuery: "needle" });
  try {
    await harness.render();
    await flushAsyncWork();
    assert.deepEqual([...harness.calls].sort(), ["src/a.ts", "src/b.ts"]);
    const firstRound = harness.calls.length;

    await flushAsyncWork();
    assert.equal(harness.calls.length, firstRound, "查找模式失败后不得自动循环补充请求");
    await flushAsyncWork();
    assert.equal(harness.calls.length, firstRound, "继续等待后调用次数保持不变");
  } finally {
    await harness.unmount();
    restore();
  }
});

test("GitPane diff 加载成功后重新渲染不会重复请求", async () => {
  const restore = installDom();
  const calls: string[] = [];
  const loadedDiff: GitDiffResult = {
    path: "src/a.ts",
    availability: "patch",
    patch: "@@ -1 +1 @@\n-old\n+new",
    beforeContent: null,
    afterContent: null,
    summary: null,
  };
  const harness = createLoaderHarness({
    getDiff: (request) => {
      calls.push(request.path);
      return Promise.resolve(loadedDiff);
    },
  });
  try {
    await harness.render();
    await act(async () => {
      harness.loaderRef.current!.setExpandedPaths((current) =>
        toggleGitPaneExpandedPath(current, "src/a.ts", true),
      );
    });
    await flushAsyncWork();
    assert.deepEqual(calls, ["src/a.ts"]);
    assert.equal(
      harness.loaderRef.current!.diffStateByKey["unstaged:src/a.ts"]?.diff?.patch,
      loadedDiff.patch,
    );
    await flushAsyncWork();
    assert.deepEqual(calls, ["src/a.ts"], "已加载结果不得触发重复请求");
  } finally {
    await harness.unmount();
    restore();
  }
});

test("GitPane 刷新换代后已展开文件会重新加载 diff", async () => {
  const restore = installDom();
  const calls: string[] = [];
  const harness = createLoaderHarness({
    getDiff: (request) => {
      calls.push(request.path);
      return Promise.resolve({
        path: request.path,
        availability: "patch",
        patch: `patch-${calls.length}`,
        beforeContent: null,
        afterContent: null,
        summary: null,
      });
    },
  });
  try {
    await harness.render();
    await act(async () => {
      harness.loaderRef.current!.setExpandedPaths((current) =>
        toggleGitPaneExpandedPath(current, "src/a.ts", true),
      );
    });
    await flushAsyncWork();
    assert.deepEqual(calls, ["src/a.ts"]);
    assert.equal(
      harness.loaderRef.current!.diffStateByKey["unstaged:src/a.ts"]?.diff?.patch,
      "patch-1",
    );

    await harness.render({ revision: 2 });
    await flushAsyncWork();
    assert.deepEqual(calls, ["src/a.ts", "src/a.ts"], "刷新换代应重载已展开文件");
    assert.equal(
      harness.loaderRef.current!.diffStateByKey["unstaged:src/a.ts"]?.diff?.patch,
      "patch-2",
    );
  } finally {
    await harness.unmount();
    restore();
  }
});

test("GitPane 严格模式下立即完成的 diff 也只请求一次", async () => {
  const restore = installDom();
  const calls: string[] = [];
  const loaderRef: { current: GitPaneDiffLoader | null } = { current: null };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const options: GitPaneDiffLoaderOptions = {
    workspacePath: "C:/workspace",
    revision: 1,
    sourceId: "unstaged",
    changes: [makeChange("src/a.ts")],
    findQuery: "",
    getDiff: (request) => {
      calls.push(request.path);
      return Promise.resolve({
        path: request.path,
        availability: "patch",
        patch: "@@ -1 +1 @@\n-old\n+new",
        beforeContent: null,
        afterContent: null,
        summary: null,
      });
    },
    logger: { debug: () => {}, warn: () => {} },
  };
  try {
    await act(async () => {
      root.render(
        createElement(StrictMode, null, createElement(DiffLoaderProbe, { loaderRef, options })),
      );
    });
    await act(async () => {
      loaderRef.current!.setExpandedPaths((current) =>
        toggleGitPaneExpandedPath(current, "src/a.ts", true),
      );
    });
    await flushAsyncWork();
    assert.deepEqual(calls, ["src/a.ts"]);
    assert.equal(
      loaderRef.current!.diffStateByKey["unstaged:src/a.ts"]?.diff?.availability,
      "patch",
    );
    await flushAsyncWork();
    assert.deepEqual(calls, ["src/a.ts"], "严格模式重放后缓存状态也不得重复请求");
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    restore();
  }
});
