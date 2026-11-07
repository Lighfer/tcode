import { execFile } from "node:child_process";
import type { ExecFileOptionsWithStringEncoding } from "node:child_process";

const PROCESS_LOOKUP_TIMEOUT_MS = 1_000;
const POSIX_PROCESS_TREE_GRACE_MS = 250;
const POSIX_PROCESS_TREE_FORCE_MS = 750;
const POSIX_PROCESS_TREE_VERIFY_MS = 250;
const POSIX_PROCESS_TREE_POLL_MS = 25;
// taskkill 回退的参数，原因见 windows-process-tree.spec.md：逐条调用的耗时随并发数累加，
// 原来 2 秒的单次上限在 19 个并发时全部超时，整套 MCP 进程因此残留到应用重启。
const WINDOWS_TASKKILL_TIMEOUT_MS = 10_000;
const WINDOWS_TASKKILL_MAX_CONCURRENCY = 4;
const WINDOWS_TASKKILL_MAX_ATTEMPTS = 3;
const WINDOWS_TASKKILL_RETRY_DELAY_MS = 300;
const TASKKILL_DETAIL_MAX_LENGTH = 200;

interface CommandResult {
  error?: unknown;
  status: number | null;
  stderr: string;
  stdout: string;
}

type KillFn = typeof process.kill;
type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: ExecFileOptionsWithStringEncoding,
) => Promise<CommandResult>;

/** 一次 taskkill 尝试失败的现场，供调用方记录中间失败；最终失败仍以抛出的 Error 表达。 */
interface McpStdioProcessTreeAttemptFailure {
  attempt: number;
  /** taskkill 输出摘要（可能为空）；中文系统上的非 ASCII 文字可能是乱码，pid 等数字仍可读。 */
  detail: string;
  elapsedMs: number;
  maxAttempts: number;
  pid: number;
  /** timeout、退出码或系统错误码；都拿不到时为 unknown。 */
  status: string;
}

interface McpStdioProcessTreeTerminatorOptions {
  execFile?: ExecFileFn;
  kill?: KillFn;
  now?: () => number;
  onAttemptFailed?: (failure: McpStdioProcessTreeAttemptFailure) => void;
  platform?: NodeJS.Platform;
  sleep?: (ms: number) => Promise<void>;
}

/** 进程级并发闸门：同时在跑的 taskkill 不超过上限，其余排队，排队不占用单次超时。 */
function createSlotLimiter(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return {
    async run<T>(work: () => Promise<T>): Promise<T> {
      if (active >= limit) {
        // 槽位由释放者直接转交，active 保持不变，被唤醒时已持有槽位。
        await new Promise<void>((resolveSlot) => waiting.push(resolveSlot));
      } else {
        active++;
      }
      try {
        return await work();
      } finally {
        const next = waiting.shift();
        if (next) next();
        else active--;
      }
    },
  };
}

// 多个会话同时关闭时共用同一个闸门，不能按调用各建一个。
const taskkillSlots = createSlotLimiter(WINDOWS_TASKKILL_MAX_CONCURRENCY);

export async function terminateMcpStdioProcessTree(
  pid: number,
  options: McpStdioProcessTreeTerminatorOptions = {},
): Promise<void> {
  const platform = getPlatform(options);
  if (platform === "win32") {
    await terminateWindowsProcessTree(pid, options);
    return;
  }

  await terminatePosixProcessTree(pid, options);
}

function isProcessAlive(pid: number, options: McpStdioProcessTreeTerminatorOptions): boolean {
  const kill = options.kill ?? process.kill;
  try {
    kill(pid, 0);
    return true;
  } catch (error) {
    return isPermissionDenied(error);
  }
}

function isPermissionDenied(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EPERM"
  );
}

function getPlatform(options: McpStdioProcessTreeTerminatorOptions): NodeJS.Platform {
  return options.platform ?? process.platform;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function parsePidList(stdout: string): number[] {
  return stdout
    .split(/\s+/)
    .map((value) => Number(value))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

function getPosixProcessListArgs(platform: NodeJS.Platform): string[] {
  return platform === "darwin" ? ["-axo", "pid=,ppid="] : ["-eo", "pid=,ppid="];
}

function parseChildPidsFromProcessList(stdout: string, parentPid: number): number[] {
  const children: number[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const [pidText, ppidText] = line.trim().split(/\s+/);
    const pid = Number(pidText);
    const ppid = Number(ppidText);
    if (Number.isInteger(pid) && pid > 0 && ppid === parentPid) {
      children.push(pid);
    }
  }
  return children;
}

async function collectChildPids(
  pid: number,
  options: McpStdioProcessTreeTerminatorOptions,
): Promise<number[]> {
  const pgrepResult = await runCommand(
    "pgrep",
    ["-P", String(pid)],
    {
      encoding: "utf8",
      timeout: PROCESS_LOOKUP_TIMEOUT_MS,
    },
    options,
  );
  if (!pgrepResult.error && pgrepResult.status === 0 && pgrepResult.stdout) {
    return parsePidList(String(pgrepResult.stdout));
  }

  const psResult = await runCommand(
    "ps",
    getPosixProcessListArgs(getPlatform(options)),
    {
      encoding: "utf8",
      timeout: PROCESS_LOOKUP_TIMEOUT_MS,
    },
    options,
  );
  if (psResult.error || psResult.status !== 0 || !psResult.stdout) return [];

  return parseChildPidsFromProcessList(String(psResult.stdout), pid);
}

async function collectDescendantPids(
  pid: number,
  options: McpStdioProcessTreeTerminatorOptions,
  seen = new Set<number>(),
): Promise<number[]> {
  if (seen.has(pid)) return [];
  seen.add(pid);

  const descendants: number[] = [];
  for (const childPid of await collectChildPids(pid, options)) {
    descendants.push(childPid, ...(await collectDescendantPids(childPid, options, seen)));
  }
  return descendants;
}

function uniquePids(pids: number[]): number[] {
  return [...new Set(pids.filter((pid) => pid > 0))];
}

function killPid(
  pid: number,
  signal: NodeJS.Signals,
  options: McpStdioProcessTreeTerminatorOptions,
): void {
  const kill = options.kill ?? process.kill;
  try {
    kill(pid, signal);
  } catch {
    // 进程可能已经被 SDK close 或前一轮信号回收；关闭路径要求幂等。
  }
}

function killProcessGroup(
  pid: number,
  signal: NodeJS.Signals,
  options: McpStdioProcessTreeTerminatorOptions,
): void {
  const kill = options.kill ?? process.kill;
  try {
    kill(-pid, signal);
  } catch {
    // SDK 当前没有 detached spawn，进程组可能不存在；保留兼容未来 launcher 的能力。
  }
}

/**
 * Windows 进程树回收的 taskkill 回退（Job Object 不可用或来不及接管时使用）。
 *
 * 只要根进程仍存活就最多尝试 WINDOWS_TASKKILL_MAX_ATTEMPTS 次；根进程在任一次之后已经退出
 * 视为成功（树里个别子进程拒绝终止不影响判定）。最终失败抛出的错误带上 pid、次数、状态、
 * 总耗时和 taskkill 输出，调用方据此记录日志；中间失败通过 onAttemptFailed 上报。
 */
async function terminateWindowsProcessTree(
  pid: number,
  options: McpStdioProcessTreeTerminatorOptions,
): Promise<void> {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const startedAt = now();
  let lastFailure: Pick<McpStdioProcessTreeAttemptFailure, "detail" | "status"> | undefined;

  for (let attempt = 1; attempt <= WINDOWS_TASKKILL_MAX_ATTEMPTS; attempt++) {
    if (!isProcessAlive(pid, options)) return;

    const attemptStartedAt = now();
    const result = await taskkillSlots.run(() =>
      runCommand(
        "taskkill",
        ["/PID", String(pid), "/T", "/F"],
        {
          encoding: "utf8",
          timeout: WINDOWS_TASKKILL_TIMEOUT_MS,
          windowsHide: true,
        },
        options,
      ),
    );
    if (!didTerminationFail(result) || !isProcessAlive(pid, options)) return;

    lastFailure = {
      detail: summarizeTaskkillOutput(result),
      status: describeTaskkillStatus(result),
    };
    options.onAttemptFailed?.({
      ...lastFailure,
      attempt,
      elapsedMs: now() - attemptStartedAt,
      maxAttempts: WINDOWS_TASKKILL_MAX_ATTEMPTS,
      pid,
    });
    if (attempt < WINDOWS_TASKKILL_MAX_ATTEMPTS) await sleep(WINDOWS_TASKKILL_RETRY_DELAY_MS);
  }

  throw new Error(
    `taskkill failed for MCP stdio process tree pid=${pid} status=${lastFailure?.status ?? "unknown"} ` +
      `attempts=${WINDOWS_TASKKILL_MAX_ATTEMPTS} elapsedMs=${now() - startedAt}` +
      (lastFailure?.detail ? ` detail=${lastFailure.detail}` : ""),
  );
}

/** 超时、退出码、系统错误码依次取用；日志里的 unknown 无法区分这三类原因。 */
function describeTaskkillStatus(result: CommandResult): string {
  const error = result.error as { killed?: unknown; code?: unknown } | undefined;
  if (error?.killed === true) return "timeout";
  if (result.status !== null) return String(result.status);
  if (typeof error?.code === "string") return error.code;
  return "unknown";
}

function summarizeTaskkillOutput(result: CommandResult): string {
  const text = `${String(result.stderr ?? "")} ${String(result.stdout ?? "")}`
    .replace(/\s+/g, " ")
    .trim();
  return text.length > TASKKILL_DETAIL_MAX_LENGTH
    ? `${text.slice(0, TASKKILL_DETAIL_MAX_LENGTH)}...`
    : text;
}

async function terminatePosixProcessTree(
  pid: number,
  options: McpStdioProcessTreeTerminatorOptions,
): Promise<void> {
  if (!isProcessAlive(pid, options)) return;

  const descendants = uniquePids(await collectDescendantPids(pid, options)).reverse();
  const treePids = uniquePids([...descendants, pid]);

  killProcessGroup(pid, "SIGINT", options);
  for (const treePid of treePids) killPid(treePid, "SIGINT", options);
  await waitUntilAllExited(treePids, POSIX_PROCESS_TREE_GRACE_MS, options);
  if (!treePids.some((treePid) => isProcessAlive(treePid, options))) return;

  killProcessGroup(pid, "SIGTERM", options);
  for (const treePid of treePids) killPid(treePid, "SIGTERM", options);
  await waitUntilAllExited(treePids, POSIX_PROCESS_TREE_FORCE_MS, options);
  if (!treePids.some((treePid) => isProcessAlive(treePid, options))) return;

  const latestDescendants = uniquePids(await collectDescendantPids(pid, options)).reverse();
  const finalPids = uniquePids([...latestDescendants, ...treePids]);
  for (const treePid of finalPids) {
    if (isProcessAlive(treePid, options)) killPid(treePid, "SIGKILL", options);
  }
  killProcessGroup(pid, "SIGKILL", options);
  await waitUntilAllExited(finalPids, POSIX_PROCESS_TREE_VERIFY_MS, options);
  const remainingPids = finalPids.filter((treePid) => isProcessAlive(treePid, options));
  if (remainingPids.length > 0) {
    throw new Error(
      `SIGKILL failed for MCP stdio process tree pid=${pid} remaining=${remainingPids.join(",")}`,
    );
  }
}

async function waitUntilAllExited(
  pids: number[],
  timeoutMs: number,
  options: McpStdioProcessTreeTerminatorOptions,
): Promise<void> {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const startedAt = now();
  while (now() - startedAt < timeoutMs) {
    if (!pids.some((pid) => isProcessAlive(pid, options))) return;
    await sleep(POSIX_PROCESS_TREE_POLL_MS);
  }
}

function runCommand(
  file: string,
  args: readonly string[],
  options: ExecFileOptionsWithStringEncoding,
  terminatorOptions: McpStdioProcessTreeTerminatorOptions,
): Promise<CommandResult> {
  const execFileFn = terminatorOptions.execFile ?? defaultExecFile;
  return execFileFn(file, args, options);
}

function defaultExecFile(
  file: string,
  args: readonly string[],
  options: ExecFileOptionsWithStringEncoding,
): Promise<CommandResult> {
  return new Promise((resolveCommand) => {
    execFile(file, [...args], options, (error, stdout, stderr) => {
      resolveCommand({
        error,
        status: getExitStatus(error),
        stderr,
        stdout,
      });
    });
  });
}

function getExitStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("code" in error)) return 0;
  const code = (error as { code?: unknown }).code;
  return typeof code === "number" ? code : null;
}

function didTerminationFail(result: CommandResult): boolean {
  return Boolean(result.error) || (result.status !== null && result.status !== 0);
}
