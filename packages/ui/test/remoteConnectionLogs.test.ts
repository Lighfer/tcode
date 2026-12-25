import assert from "node:assert/strict";
import test from "node:test";
import type { RemoteConnectionOperation } from "@tcode/shared";
import {
  appendRemoteConnectionRuntimeLog,
  getRecoverableRemoteConnectionFailure,
  remoteOperationLogsToConnectionLogEntries,
  restoreRemoteConnectionFailureOperation,
  type RemoteConnectionLogEntry,
} from "../src/hooks/useRemoteConnectionLogs.js";

function entry(id: string, message: string, timestamp = "10:00:00"): RemoteConnectionLogEntry {
  return { id, level: "info", message, timestamp };
}

test("同一传输的新进度替换旧行并把最新一行移到末尾，不重复拼接百分比", () => {
  const initial = [
    entry("start", "开始下载"),
    entry("p1", "download progress: [pkg] 10.0% (1.0/10.0 MB)"),
    entry("warn", "警告：网络较慢"),
  ];
  const next = appendRemoteConnectionRuntimeLog(initial, {
    id: "p2",
    level: "info",
    message: "download progress: [pkg] 55.0% (5.5/10.0 MB)",
    timestamp: "10:00:01",
  });

  assert.deepEqual(
    next.map((item) => item.message),
    ["开始下载", "警告：网络较慢", "download progress: [pkg] 55.0% (5.5/10.0 MB)"],
  );
  assert.equal(
    next.some((item) => item.message.includes("10.0%")),
    false,
  );
  assert.deepEqual(
    appendRemoteConnectionRuntimeLog(next, {
      id: "p3",
      level: "info",
      message: "download progress: [pkg] 90.0% (9.0/10.0 MB)",
      timestamp: "10:00:02",
    }).at(-1)?.message,
    "download progress: [pkg] 90.0% (9.0/10.0 MB)",
  );
});

test("不同下载资源与不同上传传输分别保留各自最新进度", () => {
  const first = appendRemoteConnectionRuntimeLog([], {
    id: "d1",
    level: "info",
    message: "download progress: [a] 10.0%",
    timestamp: "10:00:00",
  });
  const second = appendRemoteConnectionRuntimeLog(first, {
    id: "d2",
    level: "info",
    message: "download progress: [b] 20.0%",
    timestamp: "10:00:01",
  });
  const third = appendRemoteConnectionRuntimeLog(second, {
    id: "u1",
    level: "info",
    message: "upload progress [sftp] (pkg): 30.0%",
    timestamp: "10:00:02",
  });
  const fourth = appendRemoteConnectionRuntimeLog(third, {
    id: "u2",
    level: "info",
    message: "upload progress [exec] (pkg): 40.0%",
    timestamp: "10:00:03",
  });

  assert.deepEqual(
    fourth.map((item) => item.message),
    [
      "download progress: [a] 10.0%",
      "download progress: [b] 20.0%",
      "upload progress [sftp] (pkg): 30.0%",
      "upload progress [exec] (pkg): 40.0%",
    ],
  );
  const updated = appendRemoteConnectionRuntimeLog(fourth, {
    id: "d3",
    level: "info",
    message: "download progress: [a] 60.0%",
    timestamp: "10:00:04",
  });
  assert.deepEqual(
    updated.map((item) => item.message),
    [
      "download progress: [b] 20.0%",
      "upload progress [sftp] (pkg): 30.0%",
      "upload progress [exec] (pkg): 40.0%",
      "download progress: [a] 60.0%",
    ],
  );
});

test("失败日志和普通阶段日志即使包含进度字样也不与进度行合并", () => {
  const initial = [
    entry("p1", "download progress: [pkg] 50.0% (5.0/10.0 MB)"),
    entry("p2", "download progress: 50.0% (checksum failed)", "10:00:01"),
  ];
  const next = appendRemoteConnectionRuntimeLog(initial, {
    id: "fail",
    level: "error",
    message: "下载失败：checksum mismatch",
    timestamp: "10:00:02",
  });

  assert.deepEqual(
    next.map((item) => item.message),
    [
      "download progress: [pkg] 50.0% (5.0/10.0 MB)",
      "download progress: 50.0% (checksum failed)",
      "下载失败：checksum mismatch",
    ],
  );
  const nextProgress = appendRemoteConnectionRuntimeLog(next, {
    id: "p3",
    level: "info",
    message: "download progress: [pkg] 80.0% (8.0/10.0 MB)",
    timestamp: "10:00:03",
  });
  assert.equal(
    nextProgress.filter((item) => item.message.startsWith("download progress: [pkg]")).length,
    1,
  );
  assert.equal(nextProgress.at(-1)?.message, "download progress: [pkg] 80.0% (8.0/10.0 MB)");
  assert.equal(
    nextProgress.some((item) => item.message.includes("checksum failed")),
    true,
  );
});

test("结构化操作日志保留阶段，只有 failed 状态会恢复失败原因与日志", () => {
  const baseOperation: RemoteConnectionOperation = {
    operationId: "operation-1",
    targetKind: "ssh",
    status: "failed",
    phase: "verify",
    errorCode: "remote-verify-failed",
    errorMessage: "sha256 mismatch for server-bundle",
    startedAt: 1_000,
    finishedAt: 2_000,
    logs: [
      {
        timestamp: 1_100,
        phase: "download",
        level: "info",
        message: "downloading server-bundle",
      },
      {
        timestamp: 1_200,
        phase: "verify",
        level: "error",
        message: "sha256 mismatch for server-bundle",
      },
    ],
  };

  const failure = getRecoverableRemoteConnectionFailure(baseOperation);
  assert.ok(failure);
  assert.equal(failure.errorMessage, "sha256 mismatch for server-bundle");
  assert.deepEqual(
    failure.logs.map((entry) => entry.phase),
    ["download", "verify"],
  );
  assert.deepEqual(
    remoteOperationLogsToConnectionLogEntries(baseOperation).map((entry) => entry.level),
    ["info", "error"],
  );

  assert.equal(
    getRecoverableRemoteConnectionFailure({
      ...baseOperation,
      status: "succeeded",
      errorCode: undefined,
      errorMessage: undefined,
    }),
    null,
  );
  assert.equal(
    getRecoverableRemoteConnectionFailure({
      ...baseOperation,
      status: "canceled",
      errorCode: undefined,
      errorMessage: undefined,
    }),
    null,
  );
});

test("实时连接日志和合并后的进度行保留阶段标签", () => {
  const first = appendRemoteConnectionRuntimeLog([], {
    id: "p1",
    level: "info",
    phase: "download",
    message: "download progress: [server] 10.0%",
    timestamp: "10:00:00",
  });
  assert.equal(first[0]?.phase, "download");

  const second = appendRemoteConnectionRuntimeLog(first, {
    id: "p2",
    level: "info",
    phase: "download",
    message: "download progress: [server] 60.0%",
    timestamp: "10:00:01",
  });
  assert.equal(second.length, 1);
  assert.equal(second[0]?.phase, "download");
  assert.equal(second[0]?.message, "download progress: [server] 60.0%");
});

test("重开向导恢复 Host 失败日志：当前代际回填错误码与日志，旧代际与异常不误回填", async () => {
  const operation: RemoteConnectionOperation = {
    operationId: "restore-operation-1",
    targetKind: "ssh",
    status: "failed",
    phase: "verify",
    errorCode: "remote-verify-failed",
    errorMessage: "",
    startedAt: 1_000,
    finishedAt: 2_000,
    logs: [
      { timestamp: 1_100, phase: "download", level: "info", message: "  下载服务器组件  " },
      { timestamp: 1_200, phase: "verify", level: "error", message: "sha256 mismatch" },
    ],
  };

  let resolveOperation!: (value: RemoteConnectionOperation) => void;
  const deferred = new Promise<RemoteConnectionOperation>((resolve) => {
    resolveOperation = resolve;
  });
  const restored: Array<{
    errorMessage: string;
    errorCode?: string;
    logs: RemoteConnectionLogEntry[];
  }> = [];
  let generation = 1;
  const pending = restoreRemoteConnectionFailureOperation({
    lookup: { latest: true },
    getOperation: () => deferred,
    isCurrentGeneration: () => generation === 1,
    onRestored: (failure) => restored.push(failure),
  });
  resolveOperation(operation);
  assert.equal(await pending, true);
  assert.equal(restored.length, 1);
  assert.equal(
    restored[0]?.errorMessage,
    "sha256 mismatch",
    "空 errorMessage 时回退最后一条错误日志",
  );
  assert.equal(restored[0]?.errorCode, "remote-verify-failed");
  assert.deepEqual(
    restored[0]?.logs.map((entry) => [entry.phase, entry.level, entry.message]),
    [
      ["download", "info", "下载服务器组件"],
      ["verify", "error", "sha256 mismatch"],
    ],
  );

  let resolveStale!: (value: RemoteConnectionOperation) => void;
  const stalePromise = new Promise<RemoteConnectionOperation>((resolve) => {
    resolveStale = resolve;
  });
  const staleRestored: unknown[] = [];
  const stale = restoreRemoteConnectionFailureOperation({
    lookup: { requestId: "req-stale" },
    getOperation: () => stalePromise,
    isCurrentGeneration: () => generation === 1,
    onRestored: (failure) => staleRestored.push(failure),
  });
  generation = 2;
  resolveStale(operation);
  assert.equal(await stale, false);
  assert.deepEqual(staleRestored, [], "旧打开代际返回的日志不得覆盖当前向导");

  const errors: unknown[] = [];
  const failed = restoreRemoteConnectionFailureOperation({
    lookup: { latest: true },
    getOperation: async () => {
      throw new Error("ipc unavailable");
    },
    isCurrentGeneration: () => true,
    onRestored: () => assert.fail("读取失败不得回填"),
    onError: (error) => errors.push(error),
  });
  assert.equal(await failed, false);
  assert.equal((errors[0] as Error).message, "ipc unavailable");

  let rejectStale!: (error: unknown) => void;
  const staleReject = new Promise<RemoteConnectionOperation>((_resolve, reject) => {
    rejectStale = reject;
  });
  const staleErrors: unknown[] = [];
  let staleGeneration = 7;
  const staleFailure = restoreRemoteConnectionFailureOperation({
    lookup: { latest: true },
    getOperation: () => staleReject,
    isCurrentGeneration: () => staleGeneration === 7,
    onRestored: () => assert.fail("旧代失败不得回填"),
    onError: (error) => staleErrors.push(error),
  });
  staleGeneration = 8;
  rejectStale(new Error("stale ipc failure"));
  assert.equal(await staleFailure, false);
  assert.deepEqual(staleErrors, [], "旧打开代际的读取失败不得通知当前向导");

  let succeededRestored = 0;
  assert.equal(
    await restoreRemoteConnectionFailureOperation({
      lookup: { latest: true },
      getOperation: async () => ({
        ...operation,
        status: "succeeded",
        errorCode: undefined,
        errorMessage: undefined,
      }),
      isCurrentGeneration: () => true,
      onRestored: () => {
        succeededRestored += 1;
      },
    }),
    false,
  );
  assert.equal(succeededRestored, 0);
  assert.equal(
    await restoreRemoteConnectionFailureOperation({
      lookup: { latest: true },
      getOperation: undefined,
      isCurrentGeneration: () => true,
      onRestored: () => assert.fail("平台无恢复入口时不得回填"),
    }),
    false,
  );
});
