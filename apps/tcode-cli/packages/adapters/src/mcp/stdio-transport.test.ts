import assert from "node:assert/strict";
import { test } from "node:test";
import { ProcessTreeStdioClientTransport } from "./stdio-transport.js";
import type { WindowsJobObjectController } from "./windows-job-object.js";

interface WarnRecord {
  message: string;
  context?: Record<string, unknown>;
}

function createWarnRecorder() {
  const records: WarnRecord[] = [];
  return {
    records,
    logger: {
      warn(message: string, context?: Record<string, unknown>) {
        records.push({ message, ...(context ? { context } : {}) });
      },
    },
  };
}

function createIdleChildParameters() {
  return {
    command: process.execPath,
    // stdin 保持打开就一直存活，SDK close 关闭 stdin 后立即退出，避免测试等待它的 2 秒强杀兜底。
    args: ["-e", "process.stdin.on('end', () => process.exit(0)); process.stdin.resume();"],
    stderr: "pipe" as const,
  };
}

// start() 只在 Windows 上尝试 Job Object 托管，其他平台没有可测的行为。
const windowsOnly = { skip: process.platform !== "win32" };

test("Job Object 挂入抛错时 start 仍成功，并记录带 pid 与原因的 warn", windowsOnly, async (t) => {
  const { logger, records } = createWarnRecorder();
  const transport = new ProcessTreeStdioClientTransport(createIdleChildParameters(), {
    logger,
    windowsJobObjectFactory: async () => {
      throw new Error("koffi 挂入失败");
    },
  });
  t.after(() => transport.close());

  await transport.start();

  assert.ok(transport.pid && transport.pid > 0);
  assert.equal(records.length, 1);
  assert.equal(records[0]?.context?.event, "mcp.stdio.job_object_attach.failed");
  assert.equal(records[0]?.context?.pid, transport.pid);
  assert.equal(records[0]?.context?.error, "koffi 挂入失败");
});

test("terminate 与 close 的失败都可见，且 close 仍会执行", windowsOnly, async (t) => {
  const { logger, records } = createWarnRecorder();
  const calls: string[] = [];
  const controller: WindowsJobObjectController = {
    terminate() {
      calls.push("terminate");
      throw new Error("TerminateJobObject 失败");
    },
    close() {
      calls.push("close");
      throw new Error("CloseHandle 失败");
    },
  };
  const transport = new ProcessTreeStdioClientTransport(createIdleChildParameters(), {
    logger,
    windowsJobObjectFactory: async () => controller,
  });
  t.after(() => transport.close());
  await transport.start();

  await transport.terminateWindowsJobObject();
  // 第二次调用不应再触碰已经交出的句柄。
  await transport.terminateWindowsJobObject();

  assert.deepEqual(calls, ["terminate", "close"]);
  assert.deepEqual(
    records.map((record) => ({
      event: record.context?.event,
      pid: record.context?.pid,
      error: record.context?.error,
    })),
    [
      {
        event: "mcp.stdio.job_object_terminate.failed",
        pid: transport.pid,
        error: "TerminateJobObject 失败",
      },
      {
        event: "mcp.stdio.job_object_close.failed",
        pid: transport.pid,
        error: "CloseHandle 失败",
      },
    ],
  );
});
