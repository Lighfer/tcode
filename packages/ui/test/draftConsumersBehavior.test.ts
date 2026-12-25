import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { startDraftSessionPrewarm } from "../src/v4/composer/useDraftSessionPrewarm.js";
import { useDraftPluginUiOpen } from "../src/plugin-ui/adapters/useDraftPluginUiOpen.js";
import { useTCodeSessionStore } from "../src/store/tcodeSessionStore.js";

interface RecordedCommand {
  type: string;
  payload: Record<string, unknown>;
  sessionId: string | null;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test("草稿预热：创建 ACK 后交给 onReady，未提升即销毁会清理预热会话", async () => {
  const commands: RecordedCommand[] = [];
  const createAck = createDeferred<{
    status: string;
    result?: { type: string; sessionId: string };
  }>();
  const deleteAck = createDeferred<{ status: string }>();
  const onReady: string[] = [];
  let settled = 0;
  const controller = startDraftSessionPrewarm({
    workspaceKey: "workspace-a",
    dispatchCommand: (type, payload, sessionId) => {
      commands.push({ type, payload, sessionId });
      return type === "createSession" ? createAck.promise : deleteAck.promise;
    },
    onReady: (sessionId) => onReady.push(sessionId),
    onSettled: () => {
      settled += 1;
    },
    resolveInitialConfig: () => ({ modelSelection: { providerId: "p", modelId: "m" } as never }),
  });
  assert.equal(commands.length, 1);
  assert.deepEqual(commands[0], {
    type: "createSession",
    payload: {
      workspaceId: "workspace-a",
      config: { modelSelection: { providerId: "p", modelId: "m" } },
    },
    sessionId: null,
  });
  assert.deepEqual(onReady, [], "create ACK 前不得暴露预热会话");

  createAck.resolve({
    status: "accepted",
    result: { type: "createSession", sessionId: "draft-session-1" },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(onReady, ["draft-session-1"]);
  assert.equal(settled, 1);

  controller.dispose();
  assert.equal(commands[1]?.type, "deleteSession");
  assert.equal(commands[1]?.sessionId, "draft-session-1");
  deleteAck.resolve({ status: "accepted" });
});

test("草稿预热：创建在飞时销毁会在 ACK 到达后清理；提升/pending/丢弃状态不误删", async () => {
  const commands: RecordedCommand[] = [];
  const createAck = createDeferred<{
    status: string;
    result?: { type: string; sessionId: string };
  }>();
  const onReady: string[] = [];
  const controller = startDraftSessionPrewarm({
    workspaceKey: "workspace-b",
    dispatchCommand: (type, payload, sessionId) => {
      commands.push({ type, payload, sessionId });
      return type === "createSession"
        ? createAck.promise
        : Promise.resolve({ status: "accepted" } as never);
    },
    onReady: (sessionId) => onReady.push(sessionId),
  });
  controller.dispose();
  createAck.resolve({
    status: "accepted",
    result: { type: "createSession", sessionId: "draft-session-2" },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(onReady, []);
  assert.equal(commands.filter((command) => command.type === "deleteSession").length, 1);
  assert.equal(
    commands.find((command) => command.type === "deleteSession")?.sessionId,
    "draft-session-2",
  );

  for (const lifecycle of ["promoted", "pending", "discarded"] as const) {
    const lifecycleCommands: RecordedCommand[] = [];
    const lifecycleController = startDraftSessionPrewarm({
      workspaceKey: `workspace-${lifecycle}`,
      dispatchCommand: async (type, payload, sessionId) => {
        lifecycleCommands.push({ type, payload, sessionId });
        return {
          status: "accepted",
          result: { type: "createSession", sessionId: `session-${lifecycle}` },
        } as never;
      },
      onReady: () => {},
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (lifecycle === "promoted") lifecycleController.markPromoted();
    if (lifecycle === "pending") lifecycleController.markPromotionPending();
    if (lifecycle === "discarded") lifecycleController.markDiscarded();
    lifecycleController.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(
      lifecycleCommands.some((command) => command.type === "deleteSession"),
      false,
      `${lifecycle} 状态销毁时不得删除会话`,
    );
  }
});

test("草稿预热：create 被拒或网络失败都结算 single-flight 且不产生未处理拒绝", async () => {
  let settled = 0;
  const rejected = startDraftSessionPrewarm({
    workspaceKey: "workspace-rejected",
    dispatchCommand: async () => ({ status: "rejected", reasonCode: "busy" }) as never,
    onReady: () => assert.fail("被拒创建不得就绪"),
    onSettled: () => {
      settled += 1;
    },
  });
  const failed = startDraftSessionPrewarm({
    workspaceKey: "workspace-failed",
    dispatchCommand: async () => {
      throw new Error("transport down");
    },
    onReady: () => assert.fail("失败创建不得就绪"),
    onSettled: () => {
      settled += 1;
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(settled, 2);
  rejected.dispose();
  failed.dispose();
});

function installDom(): { restore: () => void } {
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
    Node: dom.window.Node,
    requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  };
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return {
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

function DraftPluginOpenHarness(props: Parameters<typeof useDraftPluginUiOpen>[0]) {
  useDraftPluginUiOpen(props);
  return null;
}

async function renderHarness(props: Parameters<typeof useDraftPluginUiOpen>[0]): Promise<{
  rerender: (next: Parameters<typeof useDraftPluginUiOpen>[0]) => Promise<void>;
  cleanup: () => Promise<void>;
}> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(DraftPluginOpenHarness, props));
  });
  return {
    rerender: async (next) => {
      await act(async () => {
        root.render(createElement(DraftPluginOpenHarness, next));
      });
    },
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function createPluginRequest(workspacePath: string) {
  return {
    workspacePath,
    pluginId: "plugin-a",
    resourceUri: "ui://plugin-a/panel",
    title: "插件面板",
    surfaceId: "surface-1",
    serverName: "server-a",
  };
}

test("草稿插件打开请求：就绪后只消费一次并先清除请求，失效版本直接清理", async () => {
  const environment = installDom();
  try {
    const workspacePath = "C:/work/draft-plugin-open";
    const opened: Array<Record<string, unknown>> = [];
    useTCodeSessionStore.getState().requestPluginUiOpen(createPluginRequest(workspacePath));
    let clearedBeforeOpen = false;
    const baseProps: Parameters<typeof useDraftPluginUiOpen>[0] = {
      workspacePath,
      primary: true,
      focused: true,
      sessionId: null,
      readOnly: false,
      runtimeReady: true,
      effectiveSessionId: "draft-session-9",
      open: (request) => {
        clearedBeforeOpen =
          useTCodeSessionStore.getState().getWorkspaceState(workspacePath).pluginUiOpenRequest ===
          null;
        opened.push(request as unknown as Record<string, unknown>);
      },
    };
    const { rerender, cleanup } = await renderHarness(baseProps);
    try {
      assert.equal(opened.length, 1);
      assert.equal(clearedBeforeOpen, true, "必须先清除 store 请求再触发视图打开");
      assert.equal(opened[0]?.surfaceId, "surface-1");
      assert.equal(opened[0]?.serverName, "server-a");
      assert.equal(opened[0]?.parentSessionId, "draft-session-9");
      assert.equal("requestId" in (opened[0] ?? {}), false);
      assert.equal("invalidationVersion" in (opened[0] ?? {}), false);
      assert.equal(
        useTCodeSessionStore.getState().getWorkspaceState(workspacePath).pluginUiOpenRequest,
        null,
      );
      await rerender({ ...baseProps });
      assert.equal(opened.length, 1, "请求已清除后重渲染不得重复打开");
    } finally {
      await cleanup();
    }

    const staleWorkspace = "C:/work/draft-plugin-open-stale";
    const staleOpened: unknown[] = [];
    useTCodeSessionStore.getState().requestPluginUiOpen(createPluginRequest(staleWorkspace));
    useTCodeSessionStore.setState((state) => {
      const workspace = state.workspaces[staleWorkspace];
      assert.ok(workspace?.pluginUiOpenRequest);
      return {
        workspaces: {
          ...state.workspaces,
          [staleWorkspace]: {
            ...workspace,
            draftRuntimeInvalidationVersion: workspace.draftRuntimeInvalidationVersion + 1,
            pluginUiOpenRequest: {
              ...workspace.pluginUiOpenRequest,
              invalidationVersion: 0,
            },
          },
        },
      };
    });
    const stale = await renderHarness({
      ...baseProps,
      workspacePath: staleWorkspace,
      open: (request) => staleOpened.push(request),
    });
    try {
      assert.deepEqual(staleOpened, [], "失效代际的打开请求不得打开面板");
      assert.equal(
        useTCodeSessionStore.getState().getWorkspaceState(staleWorkspace).pluginUiOpenRequest,
        null,
      );
    } finally {
      await stale.cleanup();
    }

    const guardedWorkspace = "C:/work/draft-plugin-open-guarded";
    const guardedOpened: unknown[] = [];
    useTCodeSessionStore.getState().requestPluginUiOpen(createPluginRequest(guardedWorkspace));
    const guarded = await renderHarness({
      ...baseProps,
      workspacePath: guardedWorkspace,
      runtimeReady: false,
      open: (request) => guardedOpened.push(request),
    });
    try {
      assert.deepEqual(guardedOpened, []);
      assert.ok(
        useTCodeSessionStore.getState().getWorkspaceState(guardedWorkspace).pluginUiOpenRequest !==
          null,
        "未就绪时请求应保留等待就绪后消费",
      );
    } finally {
      await guarded.cleanup();
    }
  } finally {
    environment.restore();
  }
});
