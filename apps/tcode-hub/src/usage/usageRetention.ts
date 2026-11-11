import { logError, logInfo } from "../logger.js";
import type { ClientUsageStore } from "./clientUsage.js";

const USAGE_RETENTION_INTERVAL_MS = 60 * 60 * 1000;

/**
 * 保留期开启时，启动时立即清理一次，此后按固定间隔清理；返回停止函数。定时器不阻止进程退出。
 * 保留期为 0 时不做任何事。清理只删用量明细，不改按日汇总，统计结果不变。
 * 上一轮没结束时跳过本轮：明细很多时一轮会跨越多个间隔，不让两轮清理交错。
 */
export function startUsageRetention(
  store: Pick<ClientUsageStore, "pruneExpired">,
  retentionDays: number,
  intervalMs: number = USAGE_RETENTION_INTERVAL_MS,
): () => void {
  if (retentionDays <= 0) return () => undefined;

  let running = false;
  let stopped = false;
  const run = (): void => {
    if (running || stopped) return;
    running = true;
    const startedAt = Date.now();
    // 数据库错误会让清理整体拒绝；没有 catch 的拒绝会被 Node 当作未处理的拒绝而终止整个 Hub 进程，
    // 因此这里只记录日志，等下一轮重试。
    void store
      .pruneExpired(() => !stopped)
      .then(({ deleted, cutoff }) => {
        if (deleted === 0 || cutoff === null) return;
        logInfo(
          `已清理 ${deleted} 条早于 ${new Date(cutoff).toISOString()} 的用量明细（保留 ${retentionDays} 天），` +
            `耗时 ${Date.now() - startedAt} ms，统计汇总不受影响`,
        );
      })
      .catch((error: unknown) => {
        logError("按保留期清理用量明细失败，将在下一轮重试", error);
      })
      .finally(() => {
        running = false;
      });
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
