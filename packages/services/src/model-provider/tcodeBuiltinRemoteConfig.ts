import { downloadTCodeBuiltinRelease, type TCodeBuiltinRelease } from "@tcode/provider-node";
import type { ApiClient } from "@tcode/shared";

interface FetchTCodeBuiltinRemoteReleaseOptions {
  readonly apiClient: ApiClient;
  readonly endpointOrigin: string;
  readonly appVersion: string;
  readonly platform: string;
  readonly signal?: AbortSignal;
}

/** Services 仅注入既有网络装配；URL、预算与 Release 校验由 provider-node 唯一实现。 */
export async function fetchTCodeBuiltinRemoteRelease(
  options: FetchTCodeBuiltinRemoteReleaseOptions,
): Promise<TCodeBuiltinRelease | null> {
  return downloadTCodeBuiltinRelease({
    endpointOrigin: options.endpointOrigin,
    appVersion: options.appVersion,
    platform: options.platform,
    signal: options.signal,
    request: (url, init) => options.apiClient.request(url, init),
  });
}
