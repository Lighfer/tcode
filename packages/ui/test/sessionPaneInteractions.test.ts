import assert from "node:assert/strict";
import test from "node:test";
import {
  runForkAssistantRequest,
  subscribeCompletedTurnGitRefresh,
  type CompletedTurnRefreshState,
  type CompletedTurnRefreshStore,
} from "../src/v4/sessionPaneInteractions.js";

function createProjectionStore(initial: CompletedTurnRefreshState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const store: CompletedTurnRefreshStore = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    store,
    set(next: CompletedTurnRefreshState) {
      state = next;
      for (const listener of [...listeners]) listener();
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

function liveState(phase: string, options: { sessionId?: string; logEpoch?: number } = {}) {
  return {
    status: "live",
    snapshot: {
      sessionId: options.sessionId ?? "session-1",
      logEpoch: options.logEpoch ?? 7,
      control: { phase },
    },
  } satisfies CompletedTurnRefreshState;
}

test("整轮完成订阅：仅同 session/logEpoch 的 running -> completedSuccess 调用刷新", () => {
  const projection = createProjectionStore(liveState("running"));
  let refreshCalls = 0;
  const debugLogs: Array<{ message: string; fields?: Record<string, unknown> }> = [];
  const unsubscribe = subscribeCompletedTurnGitRefresh({
    store: projection.store,
    sessionId: "session-1",
    readOnly: false,
    selectionSideChat: false,
    onRefreshGit: () => {
      refreshCalls += 1;
    },
    logger: { debug: (message, fields) => debugLogs.push({ message, fields }) },
    workspacePath: "/workspace",
  });

  projection.set(liveState("completedSuccess"));
  assert.equal(refreshCalls, 1);
  assert.equal(debugLogs[0]?.fields?.sessionId, "session-1");
  assert.equal(debugLogs[0]?.fields?.workspacePath, "/workspace");

  projection.set(liveState("completedSuccess"));
  assert.equal(refreshCalls, 1, "非 running 起点的状态变化不得重复刷新");

  projection.set(liveState("running"));
  projection.set(liveState("completedSuccess", { logEpoch: 8 }));
  assert.equal(refreshCalls, 1, "日志换代后的完成不得冒充旧回合完成");

  projection.set(liveState("completedSuccess", { logEpoch: 8 }));
  projection.set(liveState("running", { logEpoch: 8 }));
  projection.set(liveState("completedSuccess", { sessionId: "session-2", logEpoch: 8 }));
  assert.equal(refreshCalls, 1, "切换会话后的完成不得刷新旧会话");

  projection.set(liveState("running", { sessionId: "session-1", logEpoch: 8 }));
  projection.set(liveState("completedSuccess", { sessionId: "session-1", logEpoch: 8 }));
  assert.equal(refreshCalls, 2);

  unsubscribe();
  assert.equal(projection.listenerCount, 0);
});

test("整轮完成订阅：挂载历史完成/断连重连/只读与侧聊不触发刷新", () => {
  const history = createProjectionStore(liveState("completedSuccess"));
  let refreshCalls = 0;
  subscribeCompletedTurnGitRefresh({
    store: history.store,
    sessionId: "session-1",
    readOnly: false,
    selectionSideChat: false,
    onRefreshGit: () => {
      refreshCalls += 1;
    },
    workspacePath: "/workspace",
  });
  history.set(liveState("completedSuccess"));
  history.set({ status: "disconnected", snapshot: liveState("completedSuccess").snapshot });
  history.set(liveState("completedSuccess"));
  history.set(liveState("running"));
  history.set({ status: "disconnected", snapshot: liveState("completedSuccess").snapshot });
  history.set(liveState("completedSuccess"));
  assert.equal(refreshCalls, 0, "历史挂载与断连恢复不得冒充新完成");

  for (const options of [
    { readOnly: true, selectionSideChat: false, onRefreshGit: () => {} },
    { readOnly: false, selectionSideChat: true, onRefreshGit: () => {} },
    { readOnly: false, selectionSideChat: false, onRefreshGit: undefined },
  ]) {
    const guarded = createProjectionStore(liveState("running"));
    const unsubscribe = subscribeCompletedTurnGitRefresh({
      store: guarded.store,
      sessionId: "session-1",
      workspacePath: "/workspace",
      ...options,
    });
    assert.equal(guarded.listenerCount, 0, "被禁用场景不应挂载订阅");
    guarded.set(liveState("completedSuccess"));
    unsubscribe();
  }
});

test("forkAssistant：等待 ACK 期间不跳转，accepted/duplicate 才切到子会话", async () => {
  let resolveAck!: (value: {
    status: string;
    result?: { type?: string; sessionId?: string } | null;
  }) => void;
  const request = new Promise<{
    status: string;
    result?: { type?: string; sessionId?: string } | null;
  }>((resolve) => {
    resolveAck = resolve;
  });
  const created: string[] = [];
  const toasts: string[] = [];
  const pending = runForkAssistantRequest({
    sessionId: "session-1",
    request: () => request,
    toast: (message) => toasts.push(message),
    failureMessage: "分叉失败",
    onSessionCreated: (sessionId) => created.push(sessionId),
  });
  assert.deepEqual(created, []);
  resolveAck({ status: "accepted", result: { type: "forkAssistant", sessionId: "child-1" } });
  await pending;
  assert.deepEqual(created, ["child-1"]);
  assert.deepEqual(toasts, []);

  await runForkAssistantRequest({
    sessionId: "session-1",
    request: async () => ({
      status: "duplicate",
      result: { type: "forkAssistant", sessionId: "child-2" },
    }),
    toast: (message) => toasts.push(message),
    failureMessage: "分叉失败",
    onSessionCreated: (sessionId) => created.push(sessionId),
  });
  assert.deepEqual(created, ["child-1", "child-2"]);

  await runForkAssistantRequest({
    sessionId: "session-1",
    request: async () => ({ status: "accepted", result: { type: "other", sessionId: "child-3" } }),
    toast: (message) => toasts.push(message),
    failureMessage: "分叉失败",
    onSessionCreated: (sessionId) => created.push(sessionId),
  });
  assert.deepEqual(created, ["child-1", "child-2"]);
});

test("forkAssistant：拒绝 ACK 与请求异常都提示失败且不产生未处理拒绝", async () => {
  const lifecycleWarnings: Array<{ message: string; fields?: Record<string, unknown> }> = [];
  const networkWarnings: Array<{ message: string; fields?: Record<string, unknown> }> = [];
  const toasts: string[] = [];
  const created: string[] = [];

  await runForkAssistantRequest({
    sessionId: "session-1",
    request: async () => ({ status: "rejected", reasonCode: "staleRevision" }),
    logger: {
      lifecycle: {
        warn: (message, fields) => lifecycleWarnings.push({ message, fields }),
      },
    },
    toast: (message) => toasts.push(message),
    failureMessage: "分叉失败",
    onSessionCreated: (sessionId) => created.push(sessionId),
  });
  assert.deepEqual(toasts, ["分叉失败"]);
  assert.equal(lifecycleWarnings[0]?.fields?.reasonCode, "staleRevision");
  assert.deepEqual(created, []);

  await runForkAssistantRequest({
    sessionId: "session-1",
    request: async () => {
      throw new Error("transport down");
    },
    logger: {
      lifecycle: {
        warn: (message, fields) => lifecycleWarnings.push({ message, fields }),
      },
      warn: (message, fields) => networkWarnings.push({ message, fields }),
    },
    toast: (message) => toasts.push(message),
    failureMessage: "分叉失败",
    onSessionCreated: (sessionId) => created.push(sessionId),
  });
  assert.deepEqual(toasts, ["分叉失败", "分叉失败"]);
  assert.equal(lifecycleWarnings.length, 2);
  assert.equal((lifecycleWarnings[1]?.fields?.error as Error).message, "transport down");
  assert.equal(networkWarnings.length, 0);
  assert.deepEqual(created, []);
});
