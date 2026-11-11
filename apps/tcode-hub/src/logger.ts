function timestamp(): string {
  return new Date().toISOString();
}

export function logInfo(message: string): void {
  console.log(`${timestamp()} [信息] ${message}`);
}

/** 可恢复的异常或被拒绝的外部输入；不带堆栈，原因写进 message。 */
export function logWarn(message: string): void {
  console.warn(`${timestamp()} [警告] ${message}`);
}

interface ThrottledWarning {
  lastLoggedAt: number;
  /** 间隔内被合并、没有写出的条数。 */
  suppressed: number;
}

const throttledWarnings = new Map<string, ThrottledWarning>();
/** 键数量的保护上限：键可能来自外部来源地址，不能让它无限增长。 */
const MAX_THROTTLED_KEYS = 1000;

/**
 * 同一键的警告在间隔内只写第一条，其余只计数；间隔过后的下一条附带被合并的条数。
 * 用于外部请求可以高频触发的警告（限速、终端数量上限），避免异常客户端把日志刷满。
 * `now` 仅供测试注入，单位毫秒。
 */
export function logWarnThrottled(
  key: string,
  message: string,
  intervalMs: number,
  now: number = Date.now(),
): void {
  const state = throttledWarnings.get(key);
  if (state && now - state.lastLoggedAt < intervalMs) {
    state.suppressed += 1;
    return;
  }
  if (!state && throttledWarnings.size >= MAX_THROTTLED_KEYS) throttledWarnings.clear();
  const merged = state?.suppressed ?? 0;
  throttledWarnings.set(key, { lastLoggedAt: now, suppressed: 0 });
  logWarn(merged > 0 ? `${message}（上一时段另有 ${merged} 条相同警告被合并）` : message);
}

export function logError(message: string, error?: unknown): void {
  const detail = error instanceof Error ? ` ${error.stack ?? error.message}` : "";
  console.error(`${timestamp()} [错误] ${message}${detail}`);
}
