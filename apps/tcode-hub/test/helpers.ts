import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import { loadHubConfig } from "../src/config.js";
import { createHubContext, type HubContext } from "../src/context.js";
import { createHubApp, type HubAppOptions } from "../src/http/app.js";

export interface TestHub {
  hub: HubContext;
  app: Hono;
  root: string;
  dispose(): Promise<void>;
}

/** 在独立临时目录中创建完整 Hub（真实 SQLite 与文件系统），测试结束后整体清理。 */
export async function createTestHub(
  env: NodeJS.ProcessEnv = {},
  appOptions: HubAppOptions = {},
): Promise<TestHub> {
  const root = await mkdtemp(join(tmpdir(), "tcode-hub-test-"));
  const config = loadHubConfig({
    HUB_DATA_DIR: join(root, "data"),
    HUB_WEB_DIR: join(root, "web"),
    HUB_ADMIN_WEB_DIR: join(root, "admin"),
    ...env,
  });
  const hub = createHubContext(config);
  return {
    hub,
    app: createHubApp(hub, appOptions),
    root,
    async dispose() {
      if (hub.db.isOpen) hub.db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

/** 监听指定地址的临时端口，供真实客户端代码通过 HTTP 访问；默认回环地址。 */
export function listenOnAddress(
  app: Hono,
  hostname = "127.0.0.1",
): Promise<{ origin: string; close(): Promise<void> }> {
  return new Promise((resolveListening) => {
    const server = serve({ fetch: app.fetch, port: 0, hostname }, (info: AddressInfo) => {
      resolveListening({
        origin: `http://${hostname}:${info.port}`,
        close: () =>
          new Promise<void>((resolveClosed) => {
            server.close(() => resolveClosed());
            if ("closeAllConnections" in server) server.closeAllConnections();
          }),
      });
    });
  });
}
