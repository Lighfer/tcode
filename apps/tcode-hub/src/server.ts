import { serve } from "@hono/node-server";
import { clearStagedUploads } from "./admin/adminBody.js";
import type { HubContext } from "./context.js";
import { createHubApp } from "./http/app.js";
import { logError, logInfo } from "./logger.js";
import { startShareGc } from "./share/shareLifecycle.js";
import { seedBundledSkills } from "./skills/seedSkills.js";

/** 启动 HTTP 服务并在收到终止信号时有序关闭，保证 SQLite WAL 正常落盘。 */
export async function startServer(hub: HubContext): Promise<void> {
  await clearStagedUploads(hub.paths.uploadsDir);
  await seedBundledSkills(hub);
  const app = createHubApp(hub);
  return new Promise((resolveStarted, rejectStarted) => {
    let stopShareGc: (() => void) | undefined;
    const server = serve(
      { fetch: app.fetch, port: hub.config.port, hostname: hub.config.host },
      (info) => {
        logInfo(`Hub 已启动: http://${info.address}:${info.port}/ 数据目录: ${hub.config.dataDir}`);
        stopShareGc = startShareGc(hub.shares, hub.shareFiles);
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
