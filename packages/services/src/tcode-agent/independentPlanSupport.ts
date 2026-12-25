import { tcodeProtocolMethods, tcodeRuntimeCapabilitiesSchema } from "@tcode/shared";
import type { TCodeProtocolClient } from "./tcodeProtocolClient.js";

type Capabilities = ReturnType<typeof tcodeRuntimeCapabilitiesSchema.parse>;
const checks = new WeakMap<object, { directorySource: boolean; promise: Promise<Capabilities> }>();

/** 同一client复用能力探测；只有真实消费目录来源的Host才协商新反向请求字段。 */
export function negotiateRuntimeCapabilities(
  client: Pick<TCodeProtocolClient, "request">,
  directorySource = false,
): Promise<Capabilities> {
  const cached = checks.get(client);
  if (cached && (!directorySource || cached.directorySource)) return cached.promise;
  const promise = client
    .request(
      tcodeProtocolMethods.runtimeCapabilities,
      directorySource
        ? { hostCapabilities: { sessionDirectorySource: true, sessionWorkspaceRouting: true } }
        : {},
      tcodeRuntimeCapabilitiesSchema,
    )
    .catch((cause: unknown) => {
      // 旧CLI不认识能力查询可保旧路径；通信失败不能伪装成支持或固定成功。
      if (cause && typeof cause === "object" && "code" in cause && cause.code === -32601) return {};
      // 能力升级可能已登记新请求；旧探测的迟到失败不能抹掉新结果。
      if (checks.get(client)?.promise === promise) checks.delete(client);
      throw cause;
    });
  checks.set(client, { directorySource, promise });
  return promise;
}

/** Host 更新不代表远端 CLI 已更新；旧 CLI 会剥掉 Plan 字段，必须在发送前确认执行端。 */
export function ensureIndependentPlanSupport(
  client: Pick<TCodeProtocolClient, "request">,
): Promise<void> {
  return negotiateRuntimeCapabilities(client)
    .then((result) => {
      if (result.independentPlanState !== true) throw new Error("proto.independentPlanUnsupported");
    })
    .catch((cause: unknown) => {
      throw new Error("proto.independentPlanUnsupported", { cause });
    });
}

export async function supportsPluginDiscoveryUi(
  client: Pick<TCodeProtocolClient, "request">,
): Promise<boolean> {
  return (await negotiateRuntimeCapabilities(client)).pluginDiscoveryUi === true;
}

/** plugins/overview 的 includeExtensionSummary：旧 CLI 的参数 schema 是 strict，多一个键整条拒绝。 */
export async function supportsPluginExtensionSummary(
  client: Pick<TCodeProtocolClient, "request">,
): Promise<boolean> {
  return (await negotiateRuntimeCapabilities(client)).pluginExtensionSummary === true;
}

const genUiContextChecks = new WeakMap<object, Promise<void>>();

/** 页面状态不能回退到拼接用户正文；旧 CLI 不支持时必须保留草稿并拒绝发送。 */
export function ensureGenUiContextSupport(
  client: Pick<TCodeProtocolClient, "request">,
): Promise<void> {
  const cached = genUiContextChecks.get(client);
  if (cached) return cached;
  const check = negotiateRuntimeCapabilities(client)
    .then((result) => {
      if (result.genUiContext !== true) throw new Error("proto.genUiContextUnsupported");
    })
    .catch((cause: unknown) => {
      genUiContextChecks.delete(client);
      throw new Error("proto.genUiContextUnsupported", { cause });
    });
  genUiContextChecks.set(client, check);
  return check;
}
