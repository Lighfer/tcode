import {
  tcodeProtocolMethods,
  tcodePluginsReferenceCatalogResultSchema,
  type TCodePluginsReferenceCatalogParams,
} from "@tcode/shared";
import type { TCodeProtocolClient } from "#src/tcode-agent/tcodeProtocolClient.js";

/** 旧协议严格校验响应；新展示字段走独立入口，只有 -32601 能证明旧 Agent 不支持。 */
export async function requestPluginReferenceCatalog(
  client: Pick<TCodeProtocolClient, "request">,
  params: TCodePluginsReferenceCatalogParams,
) {
  try {
    return await client.request(
      tcodeProtocolMethods.pluginsReferenceCatalogWithCategory,
      params,
      tcodePluginsReferenceCatalogResultSchema,
    );
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && error.code === -32601))
      throw error;
    return client.request(
      tcodeProtocolMethods.pluginsReferenceCatalog,
      params,
      tcodePluginsReferenceCatalogResultSchema,
    );
  }
}
