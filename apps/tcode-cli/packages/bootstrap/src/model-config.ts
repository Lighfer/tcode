import type {
  ProviderEndpointRoutingPort,
} from "@tcode/contracts";
import type {
  AiSdkModelExecutionConfig,
  AiSdkNetworkConfig,
  EnvRecord,
} from "@tcode/adapters/model";
import { normalizeTCodeSourceHeaderValue, TCODE_APP_VERSION_ENV } from "@tcode/shared";

interface RuntimeExecutionConfigOptions {
  appVersion?: string;
  endpointRoutingPort?: ProviderEndpointRoutingPort;
  network?: AiSdkNetworkConfig;
}

export type ModelProviderSourceTitle = "cli" | "electron";

export function createRuntimeAiSdkModelExecutionConfig(
  env: EnvRecord = process.env,
  options: RuntimeExecutionConfigOptions = {},
): AiSdkModelExecutionConfig {
  const network = normalizeAiSdkNetworkConfig(options.network);
  return {
    defaultHeaders: buildModelRequestHeaders(env, options),
    env,
    ...(network ? { network } : {}),
    ...(options.endpointRoutingPort ? { endpointRoutingPort: options.endpointRoutingPort } : {}),
  };
}

function normalizeAiSdkNetworkConfig(
  network: AiSdkNetworkConfig | undefined,
): AiSdkNetworkConfig | undefined {
  if (!network?.caCertFile && !network?.httpProxy && !network?.noProxy) return undefined;
  return {
    ...(network.caCertFile ? { caCertFile: network.caCertFile } : {}),
    ...(network.httpProxy ? { httpProxy: network.httpProxy } : {}),
    ...(network.noProxy ? { noProxy: network.noProxy } : {}),
  };
}

/**
 * 模型请求会发往用户配置的任意第三方服务，因此只携带协议层的 User-Agent（产品名与版本），
 * 不附带设备、系统、时区、语言、发布渠道或站点归因等可用于统计与追踪的标识。
 */
function buildModelRequestHeaders(
  env: EnvRecord,
  options: Pick<RuntimeExecutionConfigOptions, "appVersion">,
): Record<string, string> {
  const appVersion = normalizeTCodeSourceHeaderValue(
    env[TCODE_APP_VERSION_ENV] ?? options.appVersion,
  );
  return { "User-Agent": `TCode/${appVersion ?? "unknown"}` };
}
