import { isRemoteWorkspaceIdentity, TCODE_CUA_HUB_PLUGIN_ID } from "@tcode/shared";
import {
  resolveInstalledComputerUseRuntime,
  type ComputerUsePluginRuntimeDescriptor,
} from "@tcode/tcode-cua/plugin-runtime";
import type { IPluginManagementService } from "./pluginManagement.js";
import type { TCodeAgentPluginViewParams } from "../tcode-agent/tcodeAgentPluginParams.js";

/** 复用现有 CLI 插件事实与作用域优先级；只派生不可变描述，不另存启用状态。 */
export async function resolveEffectiveComputerUseRuntime(input: {
  pluginService: Pick<IPluginManagementService, "listPlugins">;
  context: TCodeAgentPluginViewParams;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  electronVersion?: string;
  clientVersion?: string;
}): Promise<ComputerUsePluginRuntimeDescriptor | undefined> {
  if (
    (input.platform ?? process.platform) !== "win32" ||
    input.context.remoteSessionId ||
    (input.context.workspaceIdentity && isRemoteWorkspaceIdentity(input.context.workspaceIdentity))
  )
    return undefined;
  const outcome = await input.pluginService.listPlugins(input.context);
  const plugin = outcome.plugins.find((item) => item.id === TCODE_CUA_HUB_PLUGIN_ID);
  if (!plugin?.enabled || plugin.packageStatus === "missing") return undefined;
  const descriptor = await resolveInstalledComputerUseRuntime({
    pluginRoot: plugin.rootPath,
    platform: input.platform,
    arch: input.arch,
    electronVersion: input.electronVersion,
    clientVersion: input.clientVersion,
  });
  if (descriptor.pluginVersion !== plugin.version)
    throw new Error("Computer Use 插件登记版本与安装包不一致");
  return descriptor;
}
