import { homedir } from "node:os";
import { join } from "node:path";
import type { ExecutionRequest } from "@tcode/contracts";

export const DEFAULT_TIMEOUT_MS = 300_000;
const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
export const DEFAULT_INLINE_OUTPUT_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_PERSISTED_OUTPUT_BYTES = 50 * 1024 * 1024;
/**
 * Bash 合并输出文件的默认上限。上限数值只在这里定义一次，请求与适配器选项都没有给出时使用；
 * 报错文案通过 formatOutputLimit 由它推导，规则见 bash-output-limit.spec.md。
 */
export const BASH_RUNTIME_OUTPUT_LIMIT_BYTES = 1024 * 1024 * 1024;
/** 运行期看守与残留看守读取输出文件大小的周期；超限的最大超出量约等于写入速度乘以该周期。 */
export const BASH_OUTPUT_WATCH_INTERVAL_MS = 1_000;
export const IO_DRAIN_TIMEOUT_MS = 1_000;
export const FORCE_EXIT_AFTER_KILL_MS = 5_000;
export const DEFAULT_PROGRESS_THRESHOLD_MS = 2_000;
export const DEFAULT_PROGRESS_INTERVAL_MS = 1_000;
export const DEFAULT_PROGRESS_TAIL_BYTES = 4 * 1024;

export function resolveDefaultOutputRootDir(processEnv: NodeJS.ProcessEnv = process.env): string {
  const storageRoot = processEnv.TCODE_STORAGE_DIR?.trim() || join(homedir(), ".tcode");
  return join(storageRoot, "cli", "exec");
}

export function isExpectedChildStdinClosureError(error: Error): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EPIPE" || code === "ERR_STREAM_DESTROYED";
}

export function isBashMergedOutputRequest(request: ExecutionRequest): boolean {
  return request.command.mode === "shell" && request.command.shellProfile === "posix-bash";
}

export function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "unknown";
}

export function abortSignalReason(signal: AbortSignal | undefined): unknown {
  if (!signal || !("reason" in signal)) return undefined;
  return (signal as AbortSignal & { reason?: unknown }).reason;
}

export function waitForPromise(promise: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (completed: boolean) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(completed);
    };
    timer = setTimeout(() => finish(false), timeoutMs);
    // losing timeout 不应在目标 Promise 已完成后继续单独保活 CLI。
    timer.unref?.();
    void promise.then(
      () => finish(true),
      () => finish(true),
    );
  });
}

export function formatTimeoutDuration(timeoutMs: number): string {
  if (!Number.isFinite(timeoutMs) || timeoutMs < MS_PER_SECOND) {
    return `${Math.max(0, Math.round(timeoutMs))}ms`;
  }

  if (timeoutMs < MS_PER_MINUTE) {
    return `${formatUnitValue(timeoutMs / MS_PER_SECOND)}s`;
  }

  if (timeoutMs < MS_PER_HOUR) {
    return `${formatUnitValue(timeoutMs / MS_PER_MINUTE)}m`;
  }

  return `${formatUnitValue(timeoutMs / MS_PER_HOUR)}h`;
}

function formatUnitValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/u, "");
}

/**
 * 把输出上限写成报错文案里的长度：整 GiB 写 `1GB`，整 MiB 写 `256MB`，整 KiB 写 `256KB`，
 * 其他值写成字节数。数值本身不取整，避免文案与实际判定的上限不一致。
 */
export function formatOutputLimit(limitBytes: number): string {
  const kib = 1024;
  const mib = kib * 1024;
  const gib = mib * 1024;
  if (limitBytes >= gib && limitBytes % gib === 0) return `${limitBytes / gib}GB`;
  if (limitBytes >= mib && limitBytes % mib === 0) return `${limitBytes / mib}MB`;
  if (limitBytes >= kib && limitBytes % kib === 0) return `${limitBytes / kib}KB`;
  return `${limitBytes} bytes`;
}
