import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { WindowsJobObjectController } from "../mcp/windows-job-object.js";
import * as executionUtils from "./execution-utils.js";
import { NodeExecutionAdapter } from "./node-execution-adapter.js";

interface LogRecord {
  level: "warn" | "error";
  message: string;
  context?: Record<string, unknown>;
}

function createRecorder() {
  const records: LogRecord[] = [];
  return {
    records,
    logger: {
      warn(message: string, context?: Record<string, unknown>) {
        records.push({ level: "warn", message, ...(context ? { context } : {}) });
      },
      error(message: string, _error?: Error, context?: Record<string, unknown>) {
        records.push({ level: "error", message, ...(context ? { context } : {}) });
      },
    },
  };
}

test("输出上限默认 1 GiB，报错文案由上限推导", () => {
  assert.equal(executionUtils.BASH_RUNTIME_OUTPUT_LIMIT_BYTES, 1024 * 1024 * 1024);
  assert.equal(executionUtils.formatOutputLimit(1024 * 1024 * 1024), "1GB");
  assert.equal(executionUtils.formatOutputLimit(5 * 1024 * 1024 * 1024), "5GB");
  assert.equal(executionUtils.formatOutputLimit(1536 * 1024 * 1024), "1536MB");
  assert.equal(executionUtils.formatOutputLimit(256 * 1024), "256KB");
  assert.equal(executionUtils.formatOutputLimit(1000), "1000 bytes");
});

// 以下是真实 shell 的回归：循环打印同一行的写入进程由 MSYS/POSIX 启动，
// 超限后必须真的停止，根进程退出后留下的写入进程也不能无人看守。
const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";
const realShellSkip =
  process.platform === "win32" ? !existsSync(GIT_BASH) : !existsSync("/bin/bash");
const windowsOnlySkip = process.platform !== "win32" || !existsSync(GIT_BASH);
const LIMIT_BYTES = 256 * 1024;

/** 与现场一致：脚本陷入死循环，反复打印同一行。第一个参数是唯一标记，只用来在进程表中找到它。 */
const WRITER_SCRIPT = `#!/bin/sh
while :; do
    printf 'numId3 -> abstractNumId=1\\n'
done
`;

/** 先静默一会儿再刷屏，保证根进程已经退出，写入发生在根进程之后。 */
const LATE_WRITER_SCRIPT = `#!/bin/sh
sleep 0.3
while :; do
    printf 'numId3 -> abstractNumId=1\\n'
done
`;

/** 按命令行里的唯一标记找出本测试启动的 sh 进程。 */
function listMarkedPids(marker: string): number[] {
  if (process.platform === "win32") {
    const output = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='sh.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress",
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
  const output = execFileSync("ps", ["-A", "-o", "pid=", "-o", "args="], { encoding: "utf8" });
  return output
    .split("\n")
    .filter((line) => line.includes(marker) && line.includes(".sh"))
    .map((line) => Number(line.trim().split(/\s+/u)[0]))
    .filter((pid) => Number.isInteger(pid) && pid !== process.pid);
}

async function waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return predicate();
}

async function createContext(
  t: TestContext,
  options: {
    windowsJobObjectFactory?: (pid: number) => Promise<WindowsJobObjectController | undefined>;
  } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "tcode-bash-limit-"));
  // 本进程 pid 与时间戳拼成唯一标记，避免误认其他测试或其他进程的 sh。
  const marker = `numid${process.pid}x${Date.now()}`;
  await writeFile(join(dir, "writer.sh"), WRITER_SCRIPT);
  await writeFile(join(dir, "late-writer.sh"), LATE_WRITER_SCRIPT);
  const recorder = createRecorder();
  const adapter = new NodeExecutionAdapter({
    logger: recorder.logger,
    maxPersistedOutputBytes: LIMIT_BYTES,
    outputRootDir: join(dir, "out"),
    outputWatchIntervalMs: 50,
    // 晚写入脚本在 0.3 秒后才开始刷屏，空闲窗口必须覆盖这段静默期。
    residualOutputIdleReleaseMs: 2_000,
    ...(options.windowsJobObjectFactory
      ? { windowsJobObjectFactory: options.windowsJobObjectFactory }
      : {}),
  });
  t.after(async () => {
    for (const pid of listMarkedPids(marker)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // 测试收尾时进程可能刚好退出。
      }
    }
    await adapter.close();
    await rm(dir, { force: true, recursive: true });
  });
  return { adapter, dir, marker, records: recorder.records };
}

test(
  "前台命令输出超限：写入进程随命令一起结束，结果为 output_limit",
  { skip: realShellSkip, timeout: 120_000 },
  async (t) => {
    const { adapter, dir, marker } = await createContext(t);

    const result = await adapter.run({
      command: {
        mode: "shell",
        // 命令后面还有一条语句，bash 不会对 sh 做 exec 替换，与 Bash 工具捕获 cwd 的方式一致。
        command: `eval 'sh ./writer.sh ${marker}'; pwd -P > /dev/null`,
        shellProfile: "posix-bash",
      },
      cwd: dir,
      timeoutMs: 100_000,
    });

    assert.equal(result.status, "cancelled");
    assert.equal(result.exitCode, 137);
    assert.equal(result.error?.type, "output_limit");
    const gone = await waitUntil(() => listMarkedPids(marker).length === 0, 15_000);
    assert.ok(gone, `超限结算后写入进程仍然存活: ${listMarkedPids(marker).join(",")}`);
    assert.equal(result.error?.message, "Command killed: output file exceeded 256KB");
  },
);

test(
  "根进程退出后仍在后台写入的进程：输出文件已被删除，残留看守仍能发现并结束它",
  { skip: realShellSkip, timeout: 120_000 },
  async (t) => {
    const { adapter, dir, marker, records } = await createContext(t);

    const result = await adapter.run({
      command: {
        mode: "shell",
        command: `sh ./late-writer.sh ${marker} & echo started`,
        shellProfile: "posix-bash",
      },
      cwd: dir,
      timeoutMs: 100_000,
    });

    // 根进程在写入进程开始刷屏之前已经正常退出，输出很短，前台结算会删除输出文件。
    assert.equal(result.status, "completed");
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout.text, /started/u);
    assert.doesNotMatch(result.stdout.text, /numId3/u);
    assert.ok(
      await waitUntil(() => listMarkedPids(marker).length > 0, 10_000),
      "后台写入进程没有启动，测试没有覆盖到目标场景",
    );

    const gone = await waitUntil(() => listMarkedPids(marker).length === 0, 20_000);
    assert.ok(gone, `文件超限后写入进程仍然存活: ${listMarkedPids(marker).join(",")}`);
    const exceeded = records.filter(
      (record) => record.context?.event === "execution.bash.output_residual.limit_exceeded",
    );
    assert.equal(exceeded.length, 1);
    assert.equal(exceeded[0]?.context?.pid, result.pid);
    assert.equal(exceeded[0]?.context?.limitBytes, LIMIT_BYTES);
    assert.ok(Number(exceeded[0]?.context?.bytes) > LIMIT_BYTES);
    assert.equal(
      records.some((record) => record.level === "error"),
      false,
    );
  },
);

// 以下两条复现 0.0.18：安装包没有 koffi，Bash 命令没有挂入 Job Object，
// taskkill /T 追不到 MSYS 启动的写入进程，只剩日志能让问题可见。
test(
  "Windows 没有 Job：前台超限后 taskkill 追不到写入进程，看守如实报错并在有限次尝试后停止",
  { skip: windowsOnlySkip, timeout: 120_000 },
  async (t) => {
    const { adapter, dir, marker, records } = await createContext(t, {
      windowsJobObjectFactory: async () => undefined,
    });

    const result = await adapter.run({
      command: {
        mode: "shell",
        command: `eval 'sh ./writer.sh ${marker}'; pwd -P > /dev/null`,
        shellProfile: "posix-bash",
      },
      cwd: dir,
      timeoutMs: 100_000,
    });
    assert.equal(result.error?.type, "output_limit");

    const reported = await waitUntil(
      () =>
        records.some(
          (record) => record.context?.event === "execution.bash.output_residual.unkillable",
        ),
      20_000,
    );
    assert.ok(reported, "写入进程没有被终止，却没有任何错误日志");
    const unkillable = records.find(
      (record) => record.context?.event === "execution.bash.output_residual.unkillable",
    );
    assert.equal(unkillable?.level, "error");
    assert.equal(unkillable?.context?.pid, result.pid);
    assert.equal(unkillable?.context?.limitBytes, LIMIT_BYTES);
    assert.ok(Number(unkillable?.context?.bytes) > LIMIT_BYTES);
    assert.match(String(unkillable?.context?.path), /-stdout\.log$/u);
    assert.ok(
      listMarkedPids(marker).length > 0,
      "taskkill 意外结束了写入进程，测试没有覆盖到目标场景",
    );

    const recordCount = records.length;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    assert.equal(records.length, recordCount, "看守结束后不应继续写日志");
  },
);

test(
  "Windows 没有 Job：根进程退出后留下的写入进程无法终止，看守如实报错",
  { skip: windowsOnlySkip, timeout: 120_000 },
  async (t) => {
    const { adapter, dir, marker, records } = await createContext(t, {
      windowsJobObjectFactory: async () => undefined,
    });

    const result = await adapter.run({
      command: {
        mode: "shell",
        command: `sh ./late-writer.sh ${marker} & echo started`,
        shellProfile: "posix-bash",
      },
      cwd: dir,
      timeoutMs: 100_000,
    });
    assert.equal(result.status, "completed");

    const reported = await waitUntil(
      () =>
        records.some(
          (record) => record.context?.event === "execution.bash.output_residual.unkillable",
        ),
      20_000,
    );
    assert.ok(reported, "写入进程无法终止，却没有任何错误日志");
    const unkillable = records.find(
      (record) => record.context?.event === "execution.bash.output_residual.unkillable",
    );
    assert.equal(unkillable?.context?.pid, result.pid);
    assert.ok(listMarkedPids(marker).length > 0, "写入进程应仍然存活，测试没有覆盖到目标场景");
  },
);
