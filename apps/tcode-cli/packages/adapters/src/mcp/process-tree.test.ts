import assert from "node:assert/strict";
import { test } from "node:test";
import { terminateMcpStdioProcessTree } from "./process-tree.js";

interface FakeCommandResult {
  error?: unknown;
  status: number | null;
  stderr: string;
  stdout: string;
}

/** 用集合模拟 Windows 进程表：kill(pid, 0) 只探测存活，不发信号。 */
function createFakeProcessTable(pids: number[]) {
  const alive = new Set(pids);
  const kill = ((pid: number, signal?: string | number) => {
    if (signal === 0 && !alive.has(pid)) {
      throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
    }
    return true;
  }) as unknown as typeof process.kill;
  return { alive, kill };
}

const SUCCESS: FakeCommandResult = { status: 0, stderr: "", stdout: "" };

test("taskkill 回退的并发数不超过上限，排队的调用仍全部完成", async () => {
  const pids = Array.from({ length: 12 }, (_, index) => 1000 + index);
  const table = createFakeProcessTable(pids);
  let running = 0;
  let maxRunning = 0;
  let calls = 0;

  const execFile = async (_file: string, args: readonly string[]) => {
    calls++;
    running++;
    maxRunning = Math.max(maxRunning, running);
    await new Promise((resolve) => setTimeout(resolve, 15));
    running--;
    table.alive.delete(Number(args[1]));
    return SUCCESS;
  };

  await Promise.all(
    pids.map((pid) =>
      terminateMcpStdioProcessTree(pid, { platform: "win32", kill: table.kill, execFile }),
    ),
  );

  assert.equal(calls, 12);
  assert.ok(maxRunning <= 4, `并发 taskkill 达到 ${maxRunning}，超过上限 4`);
});

test("单次 taskkill 使用 10 秒执行上限并隐藏窗口", async () => {
  const table = createFakeProcessTable([2001]);
  const seen: Array<{
    file: string;
    args: readonly string[];
    timeout?: number;
    windowsHide?: boolean;
  }> = [];

  await terminateMcpStdioProcessTree(2001, {
    platform: "win32",
    kill: table.kill,
    execFile: async (file, args, options) => {
      seen.push({ file, args, timeout: options.timeout, windowsHide: options.windowsHide });
      table.alive.delete(2001);
      return SUCCESS;
    },
  });

  assert.deepEqual(seen, [
    { file: "taskkill", args: ["/PID", "2001", "/T", "/F"], timeout: 10_000, windowsHide: true },
  ]);
});

test("超时失败后间隔重试，第三次成功即结束并上报前两次失败", async () => {
  const table = createFakeProcessTable([3001]);
  const sleeps: number[] = [];
  const failures: Array<{ attempt: number; maxAttempts: number; status: string; pid: number }> = [];
  let calls = 0;
  let clock = 0;

  await terminateMcpStdioProcessTree(3001, {
    platform: "win32",
    kill: table.kill,
    now: () => (clock += 100),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    onAttemptFailed: (failure) =>
      failures.push({
        attempt: failure.attempt,
        maxAttempts: failure.maxAttempts,
        status: failure.status,
        pid: failure.pid,
      }),
    execFile: async () => {
      calls++;
      if (calls < 3) {
        return {
          error: Object.assign(new Error("Command failed"), { killed: true, signal: "SIGTERM" }),
          status: null,
          stderr: "",
          stdout: "",
        };
      }
      table.alive.delete(3001);
      return SUCCESS;
    },
  });

  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [300, 300]);
  assert.deepEqual(failures, [
    { attempt: 1, maxAttempts: 3, status: "timeout", pid: 3001 },
    { attempt: 2, maxAttempts: 3, status: "timeout", pid: 3001 },
  ]);
});

test("三次都失败且根进程仍存活时，错误包含 pid、次数、状态、耗时和 taskkill 输出", async () => {
  const table = createFakeProcessTable([4242]);
  let calls = 0;
  let clock = 0;

  await assert.rejects(
    terminateMcpStdioProcessTree(4242, {
      platform: "win32",
      kill: table.kill,
      now: () => (clock += 250),
      sleep: async () => {},
      execFile: async () => {
        calls++;
        return {
          error: Object.assign(new Error("Command failed"), { code: 1 }),
          status: 1,
          stderr: 'ERROR: The process "node.exe" with PID 77 could not be terminated.\r\n',
          stdout: "",
        };
      },
    }),
    (error: Error) => {
      assert.match(error.message, /pid=4242/);
      assert.match(error.message, /attempts=3/);
      assert.match(error.message, /status=1/);
      assert.match(error.message, /elapsedMs=\d+/);
      assert.match(error.message, /with PID 77 could not be terminated/);
      return true;
    },
  );

  assert.equal(calls, 3);
});

test("taskkill 无法启动时错误携带系统错误码，而不是 unknown", async () => {
  const table = createFakeProcessTable([4343]);

  await assert.rejects(
    terminateMcpStdioProcessTree(4343, {
      platform: "win32",
      kill: table.kill,
      sleep: async () => {},
      execFile: async () => ({
        error: Object.assign(new Error("spawn taskkill ENOENT"), { code: "ENOENT" }),
        status: null,
        stderr: "",
        stdout: "",
      }),
    }),
    /status=ENOENT/,
  );
});

test("taskkill 失败但根进程已经退出，视为成功且不再重试", async () => {
  const table = createFakeProcessTable([5001]);
  let calls = 0;

  await terminateMcpStdioProcessTree(5001, {
    platform: "win32",
    kill: table.kill,
    sleep: async () => {
      throw new Error("不应进入重试等待");
    },
    execFile: async () => {
      calls++;
      // 例如树里的某个子进程拒绝终止，但根进程已经被带走。
      table.alive.delete(5001);
      return { status: 128, stderr: "not found", stdout: "", error: new Error("exit 128") };
    },
  });

  assert.equal(calls, 1);
});

test("根进程本来就不存在时不启动 taskkill", async () => {
  const table = createFakeProcessTable([]);
  let calls = 0;

  await terminateMcpStdioProcessTree(6001, {
    platform: "win32",
    kill: table.kill,
    execFile: async () => {
      calls++;
      return SUCCESS;
    },
  });

  assert.equal(calls, 0);
});
