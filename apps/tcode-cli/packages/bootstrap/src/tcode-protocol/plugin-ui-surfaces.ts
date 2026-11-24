// `plugins/listUiSurfaces`：工作区级只读投影，
// 默认返回已启用插件；管理页可读取禁用声明，不启动MCP或Helper。
import {
  tcodePluginsListUiSurfacesParamsSchema,
  type TCodePluginUiSurface,
  type TCodePluginsListUiSurfacesResult,
} from "@tcode/shared";
import type { PluginMetadata } from "@tcode/contracts";
import { resolveTCodePlugins } from "../plugins.js";
import { parseParams, type TCodeProtocolAgentServerContext } from "./server-types.js";

export function listPluginUiSurfacesFromPlugins(
  plugins: readonly PluginMetadata[],
  includeDisabled = false,
): TCodePluginUiSurface[] {
  const surfaces: TCodePluginUiSurface[] = [];
  for (const plugin of plugins) {
    // 禁用插件没有运行时 MCP，入口不可用；解析仍保留在 metadata 里供管理页展示。
    if (!includeDisabled && !plugin.enabled) continue;
    for (const surface of plugin.uiSurfaces ?? []) {
      surfaces.push({
        pluginId: plugin.id,
        pluginName: plugin.name,
        id: surface.id,
        title: surface.title,
        ...(surface.icon ? { icon: surface.icon } : {}),
        server: surface.server,
        resourceUri: surface.resourceUri,
        availability: surface.availability,
      });
    }
  }
  return surfaces;
}

export async function listPluginUiSurfaces(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsListUiSurfacesResult> {
  const params = parseParams(tcodePluginsListUiSurfacesParamsSchema, rawParams);
  const outcome = await resolveTCodePlugins({
    logger: context.logger,
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    workingDirectory: params.workspace.workspacePath,
  });
  return { surfaces: listPluginUiSurfacesFromPlugins(outcome.plugins, params.includeDisabled) };
}
