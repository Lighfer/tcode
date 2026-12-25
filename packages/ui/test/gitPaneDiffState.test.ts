import assert from "node:assert/strict";
import test from "node:test";
import type { GitDiffResult } from "@tcode/shared";
import type { GitPaneFileChange } from "../src/hooks/useGitRepository.js";
import {
  pruneGitPaneExpandedPaths,
  startGitPaneDiffLoad,
  toggleGitPaneExpandedPath,
  type GitDiffLoadState,
} from "../src/GitPane/diffLoadState.js";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function makeChange(path: string, diff: GitDiffResult | null = null): GitPaneFileChange {
  return { path, diff } as unknown as GitPaneFileChange;
}

const loadedDiff: GitDiffResult = {
  path: "src/a.ts",
  availability: "patch",
  patch: "@@ -1 +1 @@\n-old\n+new",
  beforeContent: null,
  afterContent: null,
  summary: null,
};

test("Git 多项展开集合：逐项展开/收起互不影响，刷新仅清理已消失路径", () => {
  const empty: ReadonlySet<string> = new Set();
  const first = toggleGitPaneExpandedPath(empty, "a.ts", true);
  assert.deepEqual([...first], ["a.ts"]);
  assert.equal(toggleGitPaneExpandedPath(first, "a.ts", true), first, "重复展开保持原集合");

  const second = toggleGitPaneExpandedPath(first, "b.ts", true);
  assert.deepEqual([...second], ["a.ts", "b.ts"]);
  const collapsed = toggleGitPaneExpandedPath(second, "a.ts", false);
  assert.deepEqual([...collapsed], ["b.ts"], "收起 a 不影响 b");
  assert.equal(toggleGitPaneExpandedPath(collapsed, "missing.ts", false), collapsed);

  const kept = pruneGitPaneExpandedPaths(second, [{ path: "a.ts" }, { path: "c.ts" }]);
  assert.deepEqual([...kept], ["a.ts"]);
  assert.equal(
    pruneGitPaneExpandedPaths(second, [{ path: "a.ts" }, { path: "b.ts" }]),
    second,
    "全部仍存在时不替换集合引用",
  );
  assert.equal(pruneGitPaneExpandedPaths(second, [{ path: "c.ts" }]).size, 0);
});

test("Git diff 延迟加载：在飞去重、成功后写回缓存，已有结果或预置 diff 不重复请求", async () => {
  const deferred = createDeferred<GitDiffResult>();
  const pendingDiffKeys = new Set<string>();
  let state: Record<string, GitDiffLoadState> = {};
  const debugLogs: string[] = [];
  const generationRef = { current: 3 };
  const requests: Array<{ workspacePath: string; path: string; sourceId: string }> = [];
  const start = (change: GitPaneFileChange, sourceId: "unstaged" | "last-turn" = "unstaged") =>
    startGitPaneDiffLoad({
      change,
      sourceId,
      pendingDiffKeys,
      diffStateByKey: state,
      setDiffStateByKey: (updater) => {
        state = updater(state);
      },
      diffGenerationRef: generationRef,
      getDiff: (request) => {
        requests.push(request);
        return deferred.promise;
      },
      logger: {
        debug: (message) => debugLogs.push(message),
        warn: () => {},
      },
      workspacePath: "C:/workspace",
    });

  const change = makeChange("src/a.ts");
  start(change);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], {
    workspacePath: "C:/workspace",
    path: "src/a.ts",
    sourceId: "unstaged",
  });
  assert.equal(pendingDiffKeys.size, 1);
  assert.equal(Object.values(state)[0]?.loading, true);

  start(change);
  assert.equal(requests.length, 1, "同一文件在飞时不得重复请求 diff");

  deferred.resolve(loadedDiff);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pendingDiffKeys.size, 0);
  assert.equal(Object.values(state)[0]?.loading, false);
  assert.equal(Object.values(state)[0]?.diff?.patch, loadedDiff.patch);
  assert.deepEqual(debugLogs, ["[GitPane] diff 已加载"]);

  start(change);
  assert.equal(requests.length, 1, "已有缓存 diff 时不得再次请求");
  start(makeChange("src/precomputed.ts", loadedDiff), "unstaged");
  start(makeChange("src/last-turn.ts"), "last-turn");
  assert.equal(requests.length, 1, "预置 diff 与 last-turn 来源不触发延迟请求");
});

test("Git diff 延迟加载：刷新换代后旧成功/失败结果丢弃，当前代失败写 unavailable", async () => {
  const stale = createDeferred<GitDiffResult>();
  const pendingDiffKeys = new Set<string>();
  let state: Record<string, GitDiffLoadState> = {};
  const errors: string[] = [];
  const generationRef = { current: 1 };
  startGitPaneDiffLoad({
    change: makeChange("src/stale.ts"),
    sourceId: "unstaged",
    pendingDiffKeys,
    diffStateByKey: state,
    setDiffStateByKey: (updater) => {
      state = updater(state);
    },
    diffGenerationRef: generationRef,
    getDiff: () => stale.promise,
    logger: {
      debug: () => assert.fail("旧代成功不得记录加载完成"),
      warn: (message) => errors.push(message),
    },
    workspacePath: "C:/workspace",
  });
  generationRef.current = 2;
  pendingDiffKeys.clear();
  stale.resolve(loadedDiff);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(Object.values(state)[0]?.loading, true, "旧代成功结果不得覆盖当前状态");
  assert.equal(Object.values(state)[0]?.diff, null);
  assert.equal(pendingDiffKeys.size, 0);

  const staleFailure = createDeferred<GitDiffResult>();
  let staleFailureState: Record<string, GitDiffLoadState> = {};
  const staleGeneration = { current: 5 };
  startGitPaneDiffLoad({
    change: makeChange("src/stale-fail.ts"),
    sourceId: "unstaged",
    pendingDiffKeys,
    diffStateByKey: staleFailureState,
    setDiffStateByKey: (updater) => {
      staleFailureState = updater(staleFailureState);
    },
    diffGenerationRef: staleGeneration,
    getDiff: () => staleFailure.promise,
    logger: {
      debug: () => {},
      warn: () => assert.fail("旧代失败不得记录错误"),
    },
    workspacePath: "C:/workspace",
  });
  staleGeneration.current = 6;
  pendingDiffKeys.clear();
  staleFailure.reject(new Error("stale timeout"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(Object.values(staleFailureState)[0]?.loading, true);

  const currentFailure = createDeferred<GitDiffResult>();
  let failureState: Record<string, GitDiffLoadState> = {};
  const currentGeneration = { current: 9 };
  startGitPaneDiffLoad({
    change: makeChange("src/fail.ts"),
    sourceId: "unstaged",
    pendingDiffKeys,
    diffStateByKey: failureState,
    setDiffStateByKey: (updater) => {
      failureState = updater(failureState);
    },
    diffGenerationRef: currentGeneration,
    getDiff: () => currentFailure.promise,
    logger: {
      debug: () => {},
      warn: (message) => errors.push(message),
    },
    workspacePath: "C:/workspace",
  });
  currentFailure.reject(new Error("network down"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(Object.values(failureState)[0]?.loading, false);
  assert.equal(Object.values(failureState)[0]?.diff?.availability, "unavailable");
  assert.equal(Object.values(failureState)[0]?.diff?.summary, "network down");
  assert.deepEqual(errors, ["[GitPane] 读取文件 diff 失败"]);
});

test("Git diff 延迟加载：刷新换代后旧请求 finally 不得清除新代同键 pending", async () => {
  const first = createDeferred<GitDiffResult>();
  const second = createDeferred<GitDiffResult>();
  const pendingDiffKeys = new Set<string>();
  let state: Record<string, GitDiffLoadState> = {};
  const generationRef = { current: 1 };
  const requests: number[] = [];
  const start = () =>
    startGitPaneDiffLoad({
      change: makeChange("src/same.ts"),
      sourceId: "unstaged",
      pendingDiffKeys,
      diffStateByKey: state,
      setDiffStateByKey: (updater) => {
        state = updater(state);
      },
      diffGenerationRef: generationRef,
      getDiff: () => {
        requests.push(generationRef.current);
        return requests.length === 1 ? first.promise : second.promise;
      },
      logger: { debug: () => {}, warn: () => {} },
      workspacePath: "C:/workspace",
    });

  start();
  assert.deepEqual(requests, [1]);
  generationRef.current = 2;
  pendingDiffKeys.clear();
  state = {};
  start();
  assert.deepEqual(requests, [1, 2]);
  assert.equal(pendingDiffKeys.size, 1);

  first.resolve({ ...loadedDiff, patch: "old" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pendingDiffKeys.size, 1, "旧代收口不得删除新代同键 pending");
  assert.equal(Object.values(state)[0]?.loading, true);
  start();
  assert.deepEqual(requests, [1, 2], "新代仍在飞时不得重复请求 diff");

  second.resolve(loadedDiff);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pendingDiffKeys.size, 0);
  assert.equal(Object.values(state)[0]?.diff?.patch, loadedDiff.patch);
});

test("Git diff 延迟加载：失败结果不会阻止同代重新展开时重试成功", async () => {
  const failed = createDeferred<GitDiffResult>();
  const retried = createDeferred<GitDiffResult>();
  const pendingDiffKeys = new Set<string>();
  let state: Record<string, GitDiffLoadState> = {};
  const generationRef = { current: 1 };
  let requestCount = 0;
  const start = () =>
    startGitPaneDiffLoad({
      change: makeChange("src/retry.ts"),
      sourceId: "unstaged",
      pendingDiffKeys,
      diffStateByKey: state,
      setDiffStateByKey: (updater) => {
        state = updater(state);
      },
      diffGenerationRef: generationRef,
      getDiff: () => {
        requestCount += 1;
        return requestCount === 1 ? failed.promise : retried.promise;
      },
      logger: { debug: () => {}, warn: () => {} },
      workspacePath: "C:/workspace",
    });

  start();
  failed.reject(new Error("temporary network error"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(Object.values(state)[0]?.failed, true);
  assert.equal(Object.values(state)[0]?.diff?.availability, "unavailable");

  start();
  assert.equal(requestCount, 2, "失败后再次展开应允许重试");
  assert.equal(Object.values(state)[0]?.loading, true);
  assert.equal(Object.values(state)[0]?.diff, null);
  retried.resolve(loadedDiff);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(Object.values(state)[0]?.failed, false);
  assert.equal(Object.values(state)[0]?.diff?.patch, loadedDiff.patch);
  assert.equal(pendingDiffKeys.size, 0);
});
