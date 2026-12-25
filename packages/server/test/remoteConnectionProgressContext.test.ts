import assert from "node:assert/strict";
import test from "node:test";
import { createRemoteConnectionProgressContext } from "../src/remote/remoteConnectionProgressContext.js";

test("Host 进度日志与 UI 共用传输键：重复进度不重复上报，失败与普通日志保留", async () => {
  const emitted: Array<{ requestId: string; level: string; message: string }> = [];
  const context = createRemoteConnectionProgressContext({
    emit: (event) => {
      emitted.push({
        requestId: event.requestId,
        level: event.level,
        message: String(event.args[0]),
      });
    },
  });

  await context.run("req-1", async () => {
    context.report("info", ["开始下载"]);
    context.report("info", ["[remote-assets] download progress: 12.3% (1.2/10.0 MB)"]);
    // 同一行重复上报不应进入日志窗口。
    context.report("info", ["[remote-assets] download progress: 12.3% (1.2/10.0 MB)"]);
    context.report("info", ["[remote-assets] download progress: 45.6% (4.6/10.0 MB)"]);
    context.report("error", ["download progress: 45.6% (checksum failed)"]);
    context.report("info", ["download progress: 45.6% (checksum failed)"]);
  });

  assert.deepEqual(emitted, [
    { requestId: "req-1", level: "info", message: "开始下载" },
    {
      requestId: "req-1",
      level: "info",
      message: "download progress: 12.3% (1.2/10.0 MB)",
    },
    {
      requestId: "req-1",
      level: "info",
      message: "download progress: 45.6% (4.6/10.0 MB)",
    },
    {
      requestId: "req-1",
      level: "error",
      message: "download progress: 45.6% (checksum failed)",
    },
    {
      requestId: "req-1",
      level: "info",
      message: "download progress: 45.6% (checksum failed)",
    },
  ]);
});

test("Host 连接上下文把当前部署阶段附到每条进度日志", async () => {
  const emitted: Array<{
    requestId: string;
    phase?: string;
    level: string;
    message: string;
  }> = [];
  const context = createRemoteConnectionProgressContext({
    emit: (event) => {
      emitted.push({
        requestId: event.requestId,
        phase: event.phase,
        level: event.level,
        message: String(event.args[0]),
      });
    },
  });

  await context.run("req-phase", async () => {
    context.setPhase("download");
    context.report("info", ["开始下载"]);
    context.setPhase("verify");
    context.report("info", ["校验归档"]);
  });
  context.setPhase("install");

  assert.deepEqual(emitted, [
    { requestId: "req-phase", phase: "download", level: "info", message: "开始下载" },
    { requestId: "req-phase", phase: "verify", level: "info", message: "校验归档" },
  ]);
});
