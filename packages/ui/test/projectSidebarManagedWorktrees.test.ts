import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import test from "node:test";
import type {
  IManagedWorktreeInventoryService,
  ManagedWorktreeInventoryEntry,
} from "@tcode/services";
import {
  useManagedWorktreeList,
  type ManagedWorktreeListState,
} from "../src/project-sidebar/useManagedWorktrees.js";

function makeEntry(
  overrides: Partial<ManagedWorktreeInventoryEntry> & { path: string },
): ManagedWorktreeInventoryEntry {
  return {
    bucket: "3f2a",
    name: "repo",
    sourceRoot: "/repos/demo",
    state: "ok",
    head: "abcdef123456",
    branchName: null,
    commitSubject: "init",
    dirty: false,
    createdAt: 1000,
    creating: false,
    removal: null,
    project: { id: "proj-1", name: "Demo" },
    tasks: [],
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createDomEnvironment() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: "http://localhost/",
  });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Event: globalThis.Event,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    actEnvironment: (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Event: dom.window.Event,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: dom.window.navigator,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return {
    dom,
    restore() {
      if (previous.window) Object.assign(globalThis, { window: previous.window });
      else delete (globalThis as { window?: unknown }).window;
      if (previous.document) Object.assign(globalThis, { document: previous.document });
      else delete (globalThis as { document?: unknown }).document;
      if (previous.HTMLElement) Object.assign(globalThis, { HTMLElement: previous.HTMLElement });
      else delete (globalThis as { HTMLElement?: unknown }).HTMLElement;
      if (previous.Event) Object.assign(globalThis, { Event: previous.Event });
      else delete (globalThis as { Event?: unknown }).Event;
      if (previous.navigator) Object.defineProperty(globalThis, "navigator", previous.navigator);
      else delete (globalThis as { navigator?: unknown }).navigator;
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
        previous.actEnvironment;
      dom.window.close();
    },
  };
}

function flushTasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

interface HarnessState {
  state: ManagedWorktreeListState;
  reload: () => Promise<void>;
}

function renderHook(dom: JSDOM, service: IManagedWorktreeInventoryService, projectId: string) {
  const container = dom.window.document.getElementById("root") as HTMLElement;
  const root = createRoot(container);
  let latest: HarnessState | null = null;
  function Probe() {
    const { groups, loading, error, reload } = useManagedWorktreeList(service, projectId);
    latest = { state: { groups, loading, error }, reload };
    return null;
  }
  return {
    get latest(): HarnessState {
      assert.ok(latest);
      return latest;
    },
    async mount() {
      await act(async () => {
        root.render(createElement(Probe));
      });
      await act(async () => {
        await flushTasks();
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

test("弹窗读取列表按项目过滤并按源仓库分组，后台删除变化后重新读取", async () => {
  const env = createDomEnvironment();
  try {
    let entries: ManagedWorktreeInventoryEntry[] = [
      makeEntry({
        path: "/managed/aa01/repo",
        tasks: [
          {
            taskId: "task-1",
            workspacePath: "/repos/demo",
            title: "任务一",
            archived: false,
            createdAt: 100,
          },
        ],
      }),
      makeEntry({ path: "/managed/bb02/repo", sourceRoot: "/repos/demo" }),
      makeEntry({
        path: "/managed/cc03/other",
        sourceRoot: "/repos/other",
        project: { id: "proj-2", name: "Other" },
      }),
    ];
    const listeners = new Set<() => void>();
    let listCalls = 0;
    const service: IManagedWorktreeInventoryService = {
      async listWorktrees() {
        listCalls += 1;
        return entries;
      },
      async measureWorktree() {
        return { bytes: 1, lastModifiedAt: 1 };
      },
      async removeWorktree() {
        return { ok: true };
      },
      async pruneWorktrees() {},
      onDidChangeWorktrees(listener) {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
    };

    const hook = renderHook(env.dom, service, "proj-1");
    await hook.mount();

    assert.equal(listCalls, 1);
    const initialGroups = hook.latest.state.groups;
    assert.ok(initialGroups);
    assert.equal(initialGroups.length, 1);
    assert.equal(initialGroups[0]?.sourceRoot, "/repos/demo");
    assert.deepEqual(
      initialGroups[0]?.worktrees.map((worktree) => worktree.path),
      ["/managed/aa01/repo", "/managed/bb02/repo"],
    );
    assert.equal(initialGroups[0]?.worktrees[0]?.tasks[0]?.taskId, "task-1");

    // 其他入口或后台删除完成后发布变化事件，弹窗重新读取并移除已删除项。
    entries = [entries[1]!];
    await act(async () => {
      for (const listener of listeners) listener();
    });
    await act(async () => {
      await flushTasks();
    });
    assert.equal(listCalls, 2);
    assert.deepEqual(
      hook.latest.state.groups?.[0]?.worktrees.map((worktree) => worktree.path),
      ["/managed/bb02/repo"],
    );

    await hook.unmount();
    assert.equal(listeners.size, 0);
  } finally {
    env.restore();
  }
});

test("迟到的旧读取结果不覆盖较新的列表，卸载后忽略未完成读取", async () => {
  const env = createDomEnvironment();
  try {
    const first = deferred<ManagedWorktreeInventoryEntry[]>();
    const second = deferred<ManagedWorktreeInventoryEntry[]>();
    const third = deferred<ManagedWorktreeInventoryEntry[]>();
    const responses = [first.promise, second.promise, third.promise];
    let listCalls = 0;
    const listeners = new Set<() => void>();
    const service: IManagedWorktreeInventoryService = {
      listWorktrees() {
        const response = responses[listCalls];
        listCalls += 1;
        assert.ok(response);
        return response;
      },
      async measureWorktree() {
        return { bytes: 1, lastModifiedAt: 1 };
      },
      async removeWorktree() {
        return { ok: true };
      },
      async pruneWorktrees() {},
      onDidChangeWorktrees(listener) {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
    };

    const hook = renderHook(env.dom, service, "proj-1");
    await hook.mount();
    assert.equal(listCalls, 1);
    assert.equal(hook.latest.state.loading, true);

    await act(async () => {
      for (const listener of listeners) listener();
    });
    assert.equal(listCalls, 2);

    // 第二次请求先返回，随后第一次请求迟到，旧结果必须被丢弃。
    const newer = makeEntry({ path: "/managed/new/repo" });
    const stale = makeEntry({ path: "/managed/old/repo" });
    await act(async () => {
      second.resolve([newer]);
      await flushTasks();
    });
    assert.deepEqual(
      hook.latest.state.groups?.[0]?.worktrees.map((worktree) => worktree.path),
      ["/managed/new/repo"],
    );
    await act(async () => {
      first.resolve([stale]);
      await flushTasks();
    });
    assert.deepEqual(
      hook.latest.state.groups?.[0]?.worktrees.map((worktree) => worktree.path),
      ["/managed/new/repo"],
    );

    // 卸载后未完成请求返回，不再写入状态，且变化订阅已释放。
    await hook.unmount();
    assert.equal(listeners.size, 0);
    await act(async () => {
      third.resolve([makeEntry({ path: "/managed/late/repo" })]);
      await flushTasks();
    });
  } finally {
    env.restore();
  }
});
