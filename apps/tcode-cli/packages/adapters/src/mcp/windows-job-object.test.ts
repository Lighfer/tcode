import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { test } from "node:test";
import {
  attachProcessToWindowsJobObject,
  createWindowsJobObjectApiLoader,
  preloadWindowsJobObjectApi,
  type WindowsJobObjectApi,
} from "./windows-job-object.js";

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

function createFakeApi(overrides: Partial<WindowsJobObjectApi> = {}) {
  const calls: string[] = [];
  const created: boolean[] = [];
  const api: WindowsJobObjectApi = {
    create(killOnClose) {
      created.push(killOnClose);
      calls.push("create");
      return {};
    },
    assign() {
      calls.push("assign");
      return true;
    },
    terminate() {
      calls.push("terminate");
    },
    close() {
      calls.push("close");
    },
    ...overrides,
  };
  return { api, calls, created };
}

test("预加载原生接口永不抛出，调用方可以放心在 spawn 之前等待它", async () => {
  const warnings: string[] = [];

  await assert.doesNotReject(() =>
    preloadWindowsJobObjectApi({
      warn(message) {
        warnings.push(message);
      },
    }),
  );

  // Windows 上 koffi 可用，不应有降级告警；其他平台加载 kernel32 失败，只允许记录一次。
  if (process.platform === "win32") {
    assert.deepEqual(warnings, []);
  } else {
    assert.ok(warnings.length <= 1, `预加载失败告警应至多一条，实际 ${warnings.length} 条`);
  }
});

test("MCP 默认带 KILL_ON_JOB_CLOSE，Bash 显式关闭该标志", async () => {
  const mcp = createFakeApi();
  await attachProcessToWindowsJobObject(101, { api: mcp.api, platform: "win32" });
  const bash = createFakeApi();
  await attachProcessToWindowsJobObject(102, {
    api: bash.api,
    killOnClose: false,
    platform: "win32",
  });

  assert.deepEqual(mcp.created, [true]);
  assert.deepEqual(bash.created, [false]);
});

test("非 Windows 平台不触碰原生接口", async () => {
  const fake = createFakeApi();

  const controller = await attachProcessToWindowsJobObject(103, {
    api: fake.api,
    platform: "linux",
  });

  assert.equal(controller, undefined);
  assert.deepEqual(fake.calls, []);
});

test("挂入返回 false 时关闭 job 并记录带 pid 的 warn", async () => {
  const fake = createFakeApi({ assign: () => false });
  const { logger, records } = createWarnRecorder();

  const controller = await attachProcessToWindowsJobObject(104, {
    api: fake.api,
    logger,
    platform: "win32",
  });

  assert.equal(controller, undefined);
  assert.deepEqual(fake.calls, ["create", "close"]);
  assert.equal(records.length, 1);
  assert.equal(records[0]?.context?.event, "windows.job_object.attach_failed");
  assert.equal(records[0]?.context?.pid, 104);
});

test("挂入抛错时记录原始错误；关闭句柄再失败也单独可见", async () => {
  const fake = createFakeApi({
    assign() {
      throw new Error("OpenProcess denied");
    },
    close() {
      throw new Error("CloseHandle invalid handle");
    },
  });
  const { logger, records } = createWarnRecorder();

  const controller = await attachProcessToWindowsJobObject(105, {
    api: fake.api,
    logger,
    platform: "win32",
  });

  assert.equal(controller, undefined);
  assert.deepEqual(
    records.map((record) => ({
      event: record.context?.event,
      pid: record.context?.pid,
      error: record.context?.error,
    })),
    [
      { event: "windows.job_object.attach_failed", pid: 105, error: "OpenProcess denied" },
      { event: "windows.job_object.close_failed", pid: 105, error: "CloseHandle invalid handle" },
    ],
  );
});

test("controller 在 close 之后 terminate 不再触碰句柄，重复 close 只关闭一次", async () => {
  const fake = createFakeApi();

  const controller = await attachProcessToWindowsJobObject(106, {
    api: fake.api,
    platform: "win32",
  });
  controller?.close();
  controller?.terminate();
  controller?.close();

  assert.deepEqual(fake.calls, ["create", "assign", "close"]);
});

test("koffi 加载失败只记一次 warn，带原始错误、平台与架构，之后静默回退", async () => {
  const { logger, records } = createWarnRecorder();
  const loader = createWindowsJobObjectApiLoader({
    importKoffi: async () => {
      throw new Error("Cannot find module 'koffi'");
    },
  });

  assert.equal(await loader.load(logger), undefined);
  assert.equal(await loader.load(logger), undefined);

  assert.equal(records.length, 1);
  assert.equal(records[0]?.context?.event, "windows.job_object.load_failed");
  assert.equal(records[0]?.context?.error, "Cannot find module 'koffi'");
  assert.equal(records[0]?.context?.platform, process.platform);
  assert.equal(records[0]?.context?.arch, process.arch);
});

test("先无日志器调用、后有日志器调用时，加载失败仍会在第一次有日志器时上报一次", async () => {
  const { logger, records } = createWarnRecorder();
  const loader = createWindowsJobObjectApiLoader({
    importKoffi: async () => {
      throw new Error("Cannot find module 'koffi'");
    },
  });

  await loader.load(undefined);
  await loader.load(logger);
  await loader.load(logger);

  assert.equal(records.length, 1);
});

// 以下用真实 Windows 原生接口验证：根进程退出后遗留的后代（父进程已不存在，taskkill /T 追不到）
// 仍属于同一个 job。非 Windows 平台没有 Job Object，跳过。
const realJobTest = { skip: process.platform !== "win32" };

const SPAWN_ORPHAN_SCRIPT = [
  'const { spawn } = require("node:child_process");',
  'process.stdin.once("data", () => {',
  '  const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {',
  '    detached: true, stdio: "ignore", windowsHide: true,',
  "  });",
  "  grandchild.unref();",
  "  process.stdout.write(String(grandchild.pid) + '\\n');",
  "  setTimeout(() => process.exit(0), 50);",
  "});",
].join("\n");

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return predicate();
}

/** 启动“挂入 job 后才派生孙进程并退出”的根进程，返回孙进程 pid；孙进程在测试结束时一定回收。 */
async function startRootWithOrphan(
  t: { after(fn: () => void): void },
  killOnClose: boolean,
): Promise<{
  controller: NonNullable<Awaited<ReturnType<typeof attachProcessToWindowsJobObject>>>;
  orphanPid: number;
}> {
  const root: ChildProcess = spawn(process.execPath, ["-e", SPAWN_ORPHAN_SCRIPT], {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
  let orphanPid = 0;
  t.after(() => {
    if (orphanPid > 0 && isAlive(orphanPid)) process.kill(orphanPid);
    if (root.exitCode === null) root.kill();
  });

  const controller = await attachProcessToWindowsJobObject(root.pid!, { killOnClose });
  assert.ok(controller, "真实 Job Object 挂入失败：koffi 或 Windows API 不可用");

  const printed = new Promise<number>((resolve, reject) => {
    root.stdout!.once("data", (chunk: Buffer) => resolve(Number(chunk.toString().trim())));
    root.once("error", reject);
  });
  const exited = new Promise<void>((resolve) => root.once("exit", () => resolve()));
  root.stdin!.write("go\n");
  orphanPid = await printed;
  await exited;
  assert.ok(isAlive(orphanPid), "孙进程应在根进程退出后继续存活");
  return { controller, orphanPid };
}

test("真实 Job Object：根进程退出后，terminate 仍能结束遗留的孙进程", realJobTest, async (t) => {
  const { controller, orphanPid } = await startRootWithOrphan(t, false);

  controller.terminate();
  controller.close();

  assert.ok(await waitUntil(() => !isAlive(orphanPid), 3000), "terminate 之后孙进程仍存活");
});

test("真实 Job Object：killOnClose=false 时只 close 不会结束孙进程", realJobTest, async (t) => {
  const { controller, orphanPid } = await startRootWithOrphan(t, false);

  controller.close();

  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.ok(isAlive(orphanPid), "后台进程语义被破坏：close 不应结束孙进程");
});

test("真实 Job Object：killOnClose=true 时 close 即结束孙进程", realJobTest, async (t) => {
  const { controller, orphanPid } = await startRootWithOrphan(t, true);

  controller.close();

  assert.ok(await waitUntil(() => !isAlive(orphanPid), 3000), "close 之后孙进程仍存活");
});
