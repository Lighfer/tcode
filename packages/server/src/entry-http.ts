import { createLocalServices, getAppConfigDir } from "@tcode/services/node";
import {
  materializeBundledTCodeBuiltinProviderConfig,
  readBundledTCodeBuiltinProviderConfig,
} from "./bundledTCodeBuiltinProviderConfig.js";
import { createHttpServer } from "./http.js";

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
  });

  createHttpServer(services, port, {
    ...(host ? { host } : {}),
    ...(staticRoot ? { staticRoot, spaFallback: true } : {}),
    ...(authToken ? { authToken, authRequired: true } : {}),
  });
}

void main().catch((error: unknown) => {
  console.error("[tcode-server:http] startup failed", error);
  process.exitCode = 1;
});
