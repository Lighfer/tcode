import assert from "node:assert/strict";
import { execFileSync, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { WindowsJobObjectController } from "../mcp/windows-job-object.js";
import { NodeExecutionAdapter } from "./node-execution-adapter.js";
import { NodeExecutionAdapterProcess } from "./node-execution-adapter-process.js";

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
      // 适配器的日志端口新增了 error（残留写入看守使用）；这些用例只断言 warn，error 也记入同一张表便于发现意外。
      error(message: string, _error?: Error, context?: Record<string, unknown>) {
        records.push({ message, ...(context ? { context } : {}) });
      },
    },
  };
}

/** 假 taskkill：由测试决定何时结束或失败，并把时序记进共享的事件表。 */
class FakeTaskkillAdapter extends NodeExecutionAdapterProcess {
  readonly events: string[] = [];
  readonly killers: EventEmitter[] = [];

  protected override spawnTaskkillTree(pid: number): ChildProcess {
    this.events.push(`taskkill:${pid}`);
    const killer = Object.assign(new EventEmitter(), { ref: () => killer });
    this.killers.push(killer);
    return killer as unknown as ChildProcess;
  }

  terminate(child: ChildProcess, job: WindowsJobObjectController | undefined): void {
    this.terminateProcessTree(child, true, job);
  }

  attachJob(child: ChildProcess): Promise<WindowsJobObjectController | undefined> {
    return this.attachWindowsJobObject(child);
  }

  async settlePendingKills(): Promise<void> {
    await Promise.allSettled(Array.from(this.pendingBashProcessTreeKills.keys()));
  }
}

function fakeChild(pid: number, events: string[]): ChildProcess {
  return Object.assign(new EventEmitter(), {
    pid,
    exitCode: null,
    signalCode: null,
    kill: (signal?: string) => {
      events.push(`child.kill:${signal}`);
      return true;
    },
  }) as unknown as ChildProcess;
}

function fakeJob(events: string[], failures: { terminate?: Error; close?: Error } = {}) {
  const job: WindowsJobObjectController = {
    terminate() {
      events.push("job.terminate");
      if (failures.terminate) throw failures.terminate;
    },
    close() {
      events.push("job.close");
      if (failures.close) throw failures.close;
    },
  };
  return job;
}

test("Windows Bash 取消：先 taskkill，结束后再终止并关闭 job，shutdown 等待全部完成", async () => {
  const adapter = new FakeTaskkillAdapter({ platform: "win32" });
  const child = fakeChild(1001, adapter.events);
  const job = fakeJob(adapter.events);

  adapter.terminate(child, job);
  assert.deepEqual(adapter.events, ["taskkill:1001"], "taskkill 结束前不应动 job");

  let settled = false;
  const pending = adapter.settlePendingKills().then(() => {
    settled = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false, "shutdown 应等到 job 也终止之后");

  adapter.killers[0]?.emit("close", 0);
  await pending;

  assert.deepEqual(adapter.events, ["taskkill:1001", "job.terminate", "job.close"]);
});

test("taskkill 无法启动时直接结束根进程，job 仍被终止并关闭", async () => {
  const adapter = new FakeTaskkillAdapter({ platform: "win32" });
  const child = fakeChild(1002, adapter.events);
  const job = fakeJob(adapter.events);

  adapter.terminate(child, job);
  adapter.killers[0]?.emit("error", new Error("spawn taskkill ENOENT"));
  await adapter.settlePendingKills();

  assert.deepEqual(adapter.events, [
    "taskkill:1002",
    "child.kill:SIGKILL",
    "job.terminate",
    "job.close",
  ]);
});

test("job 终止失败时记录带 pid 与原因的 warn，仍然关闭句柄", async () => {
  const { logger, records } = createWarnRecorder();
  const adapter = new FakeTaskkillAdapter({ logger, platform: "win32" });
  const child = fakeChild(1003, adapter.events);
  const job = fakeJob(adapter.events, {
    close: new Error("CloseHandle invalid handle"),
    terminate: new Error("TerminateJobObject denied"),
  });

  adapter.terminate(child, job);
  adapter.killers[0]?.emit("close", 0);
  await adapter.settlePendingKills();

  assert.deepEqual(adapter.events, ["taskkill:1003", "job.terminate", "job.close"]);
  assert.deepEqual(
    records.map((record) => ({
      event: record.context?.event,
      pid: record.context?.pid,
      error: record.context?.error,
    })),
    [
      {
        event: "execution.bash.job_object_terminate.failed",
        pid: 1003,
        error: "TerminateJobObject denied",
      },
      {
        event: "execution.bash.job_object_close.failed",
        pid: 1003,
        error: "CloseHandle invalid handle",
      },
    ],
  );
});

test("没有 job 时行为与原来一致，只有 taskkill", async () => {
  const adapter = new FakeTaskkillAdapter({ platform: "win32" });
  const child = fakeChild(1004, adapter.events);

  adapter.terminate(child, undefined);
  adapter.killers[0]?.emit("close", 0);
  await adapter.settlePendingKills();

  assert.deepEqual(adapter.events, ["taskkill:1004"]);
});

test("挂入只对 Windows 且仍在运行的子进程发起", async () => {
  const calls: number[] = [];
  const factory = async (pid: number) => {
    calls.push(pid);
    return undefined;
  };

  const linux = new FakeTaskkillAdapter({ platform: "linux", windowsJobObjectFactory: factory });
  await linux.attachJob(fakeChild(2001, linux.events));

  const windows = new FakeTaskkillAdapter({ platform: "win32", windowsJobObjectFactory: factory });
  const exited = fakeChild(2002, windows.events);
  (exited as unknown as { exitCode: number }).exitCode = 0;
  await windows.attachJob(exited);
  await windows.attachJob(fakeChild(2003, windows.events));

  assert.deepEqual(calls, [2003]);
});

test("挂入失败不影响执行，只记录带 pid 与原因的 warn", async () => {
  const { logger, records } = createWarnRecorder();
  const adapter = new FakeTaskkillAdapter({
    logger,
    platform: "win32",
    windowsJobObjectFactory: async () => {
      throw new Error("koffi 挂入失败");
    },
  });

  const job = await adapter.attachJob(fakeChild(2004, adapter.events));

  assert.equal(job, undefined);
  assert.equal(records.length, 1);
  assert.equal(records[0]?.context?.event, "execution.bash.job_object_attach.failed");
  assert.equal(records[0]?.context?.pid, 2004);
  assert.equal(records[0]?.context?.error, "koffi 挂入失败");
});

// 以下是真实 Git Bash 的回归：MSYS 启动的 sleep.exe 父进程不在根 bash 的进程树里，
// taskkill /T 结束根进程后它依然存活；Job Object 按归属回收，取消时必须一起结束。
const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";
const realBashSkip = process.platform !== "win32" || !existsSync(GIT_BASH);

/** 按 sleep 的参数（唯一时长）找出本测试启动的 sleep.exe；注释里的标记不会进入其命令行。 */
function listMarkedSleepPids(marker: string): number[] {
  const output = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "Get-CimInstance Win32_Process -Filter \"Name='sleep.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress",
    ],
    { encoding: "utf8" },
  ).trim();
  if (!output) return [];
  const parsed = JSON.parse(output) as unknown;
  const items = (Array.isArray(parsed) ? parsed : [parsed]) as Array<{
    ProcessId: number;
    CommandLine?: string;
  }>;
  return items
    .filter((item) => String(item.CommandLine ?? "").includes(marker))
    .map((item) => item.ProcessId);
}

async function waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return predicate();
}

test(
  "真实 Git Bash：取消命令后 MSYS 启动的 sleep.exe 一并结束",
  { skip: realBashSkip, timeout: 60_000 },
  async (t) => {
    const outputRoot = await mkdtemp(join(tmpdir(), "tcode-bash-job-"));
    // GNU sleep 接受小数秒；用本进程 pid 与时间戳拼出唯一时长，作为 sleep.exe 的识别标记。
    const marker = `5${String(process.pid).padStart(6, "0")}.${Date.now()}`;
    const adapter = new NodeExecutionAdapter({ outputRootDir: outputRoot });
    t.after(async () => {
      for (const pid of listMarkedSleepPids(marker)) {
        try {
          process.kill(pid);
        } catch {
          // 测试收尾时进程可能刚好退出。
        }
      }
      await adapter.close();
      await rm(outputRoot, { force: true, recursive: true });
    });

    const controller = new AbortController();
    const running = adapter.run(
      {
        command: {
          mode: "shell",
          // 命令后面还有一条语句，bash 不会对 sleep 做 exec 替换，与 Bash 工具的捕获 cwd 方式一致。
          command: `eval 'sleep ${marker}'; pwd -P > /dev/null`,
          shellProfile: "posix-bash",
        },
        cwd: outputRoot,
        timeoutMs: 120_000,
      },
      { signal: controller.signal },
    );

    const appeared = await waitUntil(() => listMarkedSleepPids(marker).length > 0, 20_000);
    assert.ok(appeared, "sleep.exe 没有启动，测试没有覆盖到目标场景");

    controller.abort();
    const result = await running;
    assert.equal(result.cancelled, true);

    const gone = await waitUntil(() => listMarkedSleepPids(marker).length === 0, 10_000);
    assert.ok(gone, `取消后 sleep.exe 仍然存活: ${listMarkedSleepPids(marker).join(",")}`);
  },
);
