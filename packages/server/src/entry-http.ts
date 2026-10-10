import {
  createLocalServices,
  disposeServiceResourcesAndWait,
  getAppConfigDir,
} from "@tcode/services/node";
import {
  materializeBundledTCodeBuiltinProviderConfig,
  readBundledTCodeBuiltinProviderConfig,
} from "./bundledTCodeBuiltinProviderConfig.js";
import { createHttpServer, closeHttpServerAndWait } from "./http.js";

async function main(): Promise<void> {
  const tcodeBuiltinProviderConfigFilePath = await materializeBundledTCodeBuiltinProviderConfig({
    environmentConfigRoot: getAppConfigDir(),
    content: readBundledTCodeBuiltinProviderConfig(),
  });
  const port = Number(process.env["PORT"]) || 3030;
  const host = process.env["TCODE_SERVER_HOST"]?.trim() || process.env["HOST"]?.trim() || undefined;
  const staticRoot = process.env["TCODE_WEB_STATIC_ROOT"]?.trim() || undefined;
  const authToken = process.env["TCODE_SERVER_AUTH_TOKEN"]?.trim() || undefined;
  const services = createLocalServices({
    tcodeBuiltinProviderConfigFilePath,
    providerProvisioningTargetEnabled: Boolean(authToken),
    serviceAuthorityMode: "standalone-server",
  });

  const server = createHttpServer(services, port, {
    ...(host ? { host } : {}),
    ...(staticRoot ? { staticRoot, spaFallback: true } : {}),
    ...(authToken ? { authToken, authRequired: true } : {}),
  });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    // 先取消旁路和 Agent，再关闭 HTTP，避免长轮询或 WebSocket 留住进程。
    await disposeServiceResourcesAndWait(services);
    await closeHttpServerAndWait(server);
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
}

void main().catch((error: unknown) => {
  console.error("[tcode-server:http] startup failed", error);
  process.exitCode = 1;
});
