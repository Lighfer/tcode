import { logError, logInfo } from "../logger.js";
import type { ShareStore } from "../store/shares.js";
import type { ShareFiles } from "./shareFiles.js";

const SHARE_GC_INTERVAL_MS = 60 * 60 * 1000;

/** 先删附件目录再删记录：目录删除失败时记录仍在，下一轮清理会重试，不会留下无人引用的文件。 */
export async function discardShare(
  store: ShareStore,
  files: ShareFiles,
  id: string,
): Promise<void> {
  await files.remove(id);
  store.delete(id);
}

/** 清理已过期的分享与超时未确认的准备，返回成功清理的数量；单条失败只记录日志，不影响其余。 */
export async function purgeExpiredShares(
  store: ShareStore,
  files: ShareFiles,
  now: number = Date.now(),
): Promise<number> {
  let purged = 0;
  for (const id of store.listExpiredIds(now)) {
    try {
      await discardShare(store, files, id);
      purged += 1;
    } catch (error) {
      logError(`清理过期分享 ${id} 失败，将在下一轮重试`, error);
    }
  }
  return purged;
}

/** 启动时立即清理一次，此后按固定间隔清理；返回停止函数。定时器不阻止进程退出。 */
export function startShareGc(store: ShareStore, files: ShareFiles): () => void {
  const run = (): void => {
    // 列出过期分享的数据库读取失败时 purgeExpiredShares 会整体拒绝；没有 catch 的拒绝会被 Node
    // 当作未处理的拒绝而终止整个 Hub 进程，因此这里只记录日志，等下一轮重试。
    void purgeExpiredShares(store, files)
      .then((purged) => {
        if (purged > 0) logInfo(`已清理 ${purged} 个过期分享`);
      })
      .catch((error: unknown) => {
        logError("定期清理过期分享失败，将在下一轮重试", error);
      });
  };
  run();
  const timer = setInterval(run, SHARE_GC_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
