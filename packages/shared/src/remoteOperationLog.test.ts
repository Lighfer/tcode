import assert from "node:assert/strict";
import test from "node:test";
import { remoteConnectionOperationSchema } from "./remoteOperationLog.js";
import {
  hostRemoteWorkspaceConnectFailedResponseSchema,
  hostRemoteWorkspaceConnectionLogResponseSchema,
} from "./validation.js";

test("Host 失败消息兼容旧格式，并拒绝未知错误码或阶段", () => {
  assert.equal(
    hostRemoteWorkspaceConnectFailedResponseSchema.safeParse({
      type: "remote-workspace-connect-failed",
      requestId: "request-old-host",
      error: "远程连接失败",
    }).success,
    true,
  );
  assert.equal(
    hostRemoteWorkspaceConnectFailedResponseSchema.safeParse({
      type: "remote-workspace-connect-failed",
      requestId: "request-new-host",
      error: "校验失败",
      errorCode: "remote-verify-failed",
      phase: "verify",
    }).success,
    true,
  );
  assert.equal(
    hostRemoteWorkspaceConnectFailedResponseSchema.safeParse({
      type: "remote-workspace-connect-failed",
      requestId: "request-unknown-code",
      error: "失败",
      errorCode: "zcode-cloud-error",
    }).success,
    false,
  );
  assert.equal(
    hostRemoteWorkspaceConnectionLogResponseSchema.safeParse({
      type: "remote-workspace-connection-log",
      requestId: "request-unknown-phase",
      level: "info",
      message: "日志",
      phase: "zcode-cloud",
    }).success,
    false,
  );
});

test("持久化操作结构限制白名单与日志上限", () => {
  const logs = Array.from({ length: 101 }, (_, index) => ({
    timestamp: index,
    phase: "install",
    level: "info",
    message: `step ${index}`,
  }));
  const operation = {
    operationId: "operation-1",
    targetKind: "wsl",
    status: "failed",
    phase: "install",
    errorCode: "remote-install-failed",
    errorMessage: "install failed",
    startedAt: 1,
    finishedAt: 200,
    logs,
  };

  assert.equal(remoteConnectionOperationSchema.safeParse(operation).success, false);
  assert.equal(
    remoteConnectionOperationSchema.safeParse({ ...operation, logs: logs.slice(0, 100) }).success,
    true,
  );
  assert.equal(
    remoteConnectionOperationSchema.safeParse({
      ...operation,
      logs: logs.slice(0, 1),
      phase: "ready",
    }).success,
    false,
  );
});
