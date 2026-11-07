import assert from "node:assert/strict";
import { test } from "node:test";
import { createMcpTelemetryTracker, type McpTelemetryIsolation } from "./telemetry.js";

function createTracker() {
  return createMcpTelemetryTracker({
    idSalt: "test-salt",
    onEvent: () => undefined,
    randomId: () => "instance-1",
  });
}

function startProcess(
  tracker: ReturnType<typeof createTracker>,
  connectionId: string,
  isolation: McpTelemetryIsolation,
  pid: number,
) {
  tracker.registerConnection({
    connectionId,
    isolation,
    serverName: "plugin:demo:search",
    source: "plugin",
  });
  tracker.recordProcessStarted({ connectionId, pid });
}

test("listProcesses 列出持有该连接的会话，同一会话的多次租约只算一次", () => {
  const tracker = createTracker();
  startProcess(tracker, "connection-a", "session", 100);
  tracker.acquireOwner({
    connectionId: "connection-a",
    ownerId: "lease-1",
    sessionId: "session-a",
  });
  tracker.acquireOwner({
    connectionId: "connection-a",
    ownerId: "lease-2",
    sessionId: "session-a",
  });

  const [process] = tracker.listProcesses();

  assert.equal(process?.pid, 100);
  assert.deepEqual(process?.sessionIds, ["session-a"]);
});

test("workspace 隔离连接被多个会话共享时列出全部会话，并按会话标识排序", () => {
  const tracker = createTracker();
  startProcess(tracker, "connection-shared", "workspace", 200);
  tracker.acquireOwner({
    connectionId: "connection-shared",
    ownerId: "lease-1",
    sessionId: "session-b",
  });
  tracker.acquireOwner({
    connectionId: "connection-shared",
    ownerId: "lease-2",
    sessionId: "session-a",
  });

  const [process] = tracker.listProcesses();

  assert.deepEqual(process?.sessionIds, ["session-a", "session-b"]);
});

test("没有会话归属的连接返回空数组，而不是缺省字段", () => {
  const tracker = createTracker();
  startProcess(tracker, "connection-settings", "workspace", 300);
  // 设置页租约不带 sessionId，只表示连接被占用，不能算作某个会话的占用。
  tracker.acquireOwner({ connectionId: "connection-settings", ownerId: "settings-lease" });

  const [process] = tracker.listProcesses();

  assert.deepEqual(process?.sessionIds, []);
});

test("租约释放后该会话不再出现在占用列表里", () => {
  const tracker = createTracker();
  startProcess(tracker, "connection-shared", "workspace", 400);
  tracker.acquireOwner({
    connectionId: "connection-shared",
    ownerId: "lease-1",
    sessionId: "session-a",
  });
  tracker.acquireOwner({
    connectionId: "connection-shared",
    ownerId: "lease-2",
    sessionId: "session-b",
  });
  tracker.releaseOwner({ connectionId: "connection-shared", ownerId: "lease-1" });

  const [process] = tracker.listProcesses();

  assert.deepEqual(process?.sessionIds, ["session-b"]);
});
