import { stat } from "node:fs/promises";
import { monitorEventLoopDelay } from "node:perf_hooks";
import type { RequestStats, RequestWindow, RouteCounts } from "./http/requestStats.js";
import { logError, logInfo } from "./logger.js";

const RUNTIME_STATUS_INTERVAL_MS = 60_000;

/** 事件循环延迟直方图的采样间隔；直方图记录的是相邻两次采样的间隔，要扣掉它才是延迟。 */
const LOOP_DELAY_RESOLUTION_MS = 20;
const NANOSECONDS_PER_MILLISECOND = 1_000_000;
const BYTES_PER_MEGABYTE = 1_048_576;

export interface RuntimeStatus {
  /** 本行统计覆盖的秒数。 */
  windowSeconds: number;
  requests: RequestWindow;
  waitingControlSyncs: number;
  eventLoopDelayP99Ms: number;
  eventLoopDelayMaxMs: number;
  rssBytes: number;
  databaseBytes: number;
  walBytes: number;
}

interface RuntimeStatusSources {
  requestStats: RequestStats;
  /** 当前仍在等待变更的控制同步请求数。 */
  waitingControlSyncs: () => number;
  /** SQLite 数据库文件路径；WAL 文件路径由它加 `-wal` 得到。 */
  databasePath: string;
  intervalMs?: number;
  log?: (line: string) => void;
}

function megabytes(bytes: number): string {
  return `${(bytes / BYTES_PER_MEGABYTE).toFixed(1)} MB`;
}

function routeText(name: string, counts: RouteCounts): string {
  return `${name} ${counts.ok} 次成功、${counts.failed} 次非 2xx`;
}

/** 把一个窗口的运行状态格式化成一行中文日志。 */
export function formatRuntimeStatus(status: RuntimeStatus): string {
  return [
    `运行状态（最近 ${status.windowSeconds} 秒）：${routeText("健康检查", status.requests.health)}`,
    routeText("控制同步", status.requests.controlSync),
    routeText("用量上报", status.requests.usageUpload),
    `其他请求 ${status.requests.other} 次`,
    `等待中的控制同步 ${status.waitingControlSyncs} 个`,
    `事件循环延迟 p99 ${status.eventLoopDelayP99Ms} ms、最大 ${status.eventLoopDelayMaxMs} ms`,
    `内存 RSS ${megabytes(status.rssBytes)}`,
    `数据库 ${megabytes(status.databaseBytes)}、WAL ${megabytes(status.walBytes)}`,
  ].join("；");
}

function loopDelayMs(nanoseconds: number): number {
  return Math.max(
    0,
    Math.round(nanoseconds / NANOSECONDS_PER_MILLISECOND - LOOP_DELAY_RESOLUTION_MS),
  );
}

/** 文件不存在记为 0（WAL 在检查点之后可能不存在），其他读取失败向上抛出。 */
async function fileSize(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}

/**
 * 按固定间隔写一行运行状态并返回停止函数；窗口内没有请求时也写，用来确认进程存活。
 * 定时器不阻止进程退出。统计在每个间隔开始时同步取走，读取文件大小期间到达的请求归入下一个窗口。
 */
export function startRuntimeStatusReporter(sources: RuntimeStatusSources): () => void {
  const log = sources.log ?? logInfo;
  const loopDelay = monitorEventLoopDelay({ resolution: LOOP_DELAY_RESOLUTION_MS });
  loopDelay.enable();
  let windowStartedAt = Date.now();

  const report = async (): Promise<void> => {
    const now = Date.now();
    const requests = sources.requestStats.drain();
    const eventLoopDelayP99Ms = loopDelayMs(loopDelay.percentile(99));
    const eventLoopDelayMaxMs = loopDelayMs(loopDelay.max);
    loopDelay.reset();
    const windowSeconds = Math.max(1, Math.round((now - windowStartedAt) / 1000));
    windowStartedAt = now;

    const waitingControlSyncs = sources.waitingControlSyncs();
    const [databaseBytes, walBytes] = await Promise.all([
      fileSize(sources.databasePath),
      fileSize(`${sources.databasePath}-wal`),
    ]);
    log(
      formatRuntimeStatus({
        windowSeconds,
        requests,
        waitingControlSyncs,
        eventLoopDelayP99Ms,
        eventLoopDelayMaxMs,
        rssBytes: process.memoryUsage.rss(),
        databaseBytes,
        walBytes,
      }),
    );
  };

  const timer = setInterval(() => {
    void report().catch((error: unknown) => logError("写入运行状态失败", error));
  }, sources.intervalMs ?? RUNTIME_STATUS_INTERVAL_MS);
  timer.unref();
  return () => {
    clearInterval(timer);
    loopDelay.disable();
  };
}
