import { serve } from "@hono/node-server";
import { clearStagedUploads } from "./admin/adminBody.js";
import type { HubContext } from "./context.js";
import { createHubApp } from "./http/app.js";
import { RequestStats } from "./http/requestStats.js";
import { logError, logInfo } from "./logger.js";
import { startRuntimeStatusReporter } from "./runtimeStatus.js";
import { startShareGc } from "./share/shareLifecycle.js";
import { seedBundledSkills } from "./skills/seedSkills.js";
import { startUsageRetention } from "./usage/usageRetention.js";

/** 启动 HTTP 服务并在收到终止信号时有序关闭，保证 SQLite WAL 正常落盘。 */
export async function startServer(hub: HubContext): Promise<void> {
  await clearStagedUploads(hub.paths.uploadsDir);
  await seedBundledSkills(hub);
  const requestStats = new RequestStats();
  const app = createHubApp(hub, { requestStats });
  return new Promise((resolveStarted, rejectStarted) => {
    let stopShareGc: (() => void) | undefined;
    let stopUsageRetention: (() => void) | undefined;
    let stopRuntimeStatus: (() => void) | undefined;
    const server = serve(
      { fetch: app.fetch, port: hub.config.port, hostname: hub.config.host },
      (info) => {
        logInfo(`Hub 已启动: http://${info.address}:${info.port}/ 数据目录: ${hub.config.dataDir}`);
        stopShareGc = startShareGc(hub.shares, hub.shareFiles);
        stopUsageRetention = startUsageRetention(hub.usage, hub.config.usage.retentionDays);
        stopRuntimeStatus = startRuntimeStatusReporter({
          requestStats,
          waitingControlSyncs: () => hub.control.waitingCount(),
          databasePath: hub.paths.database,
        });
        resolveStarted();
      },
    );
    server.on("error", (error) => {
      logError("Hub 启动失败", error);
      rejectStarted(error);
    });

    const shutdown = (signal: string): void => {
      logInfo(`收到 ${signal}，正在关闭 Hub`);
      stopShareGc?.();
      stopUsageRetention?.();
      stopRuntimeStatus?.();
      hub.control.dispose();
      hub.mirror.dispose();
      server.close(() => {
        hub.db.close();
        process.exit(0);
      });
      if ("closeAllConnections" in server) server.closeAllConnections();
    };
    process.once("SIGINT", () => shutdown("SIGINT"));
    process.once("SIGTERM", () => shutdown("SIGTERM"));
  });
}
