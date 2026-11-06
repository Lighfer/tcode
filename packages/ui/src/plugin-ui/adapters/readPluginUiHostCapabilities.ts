import type { IServiceAccessor } from "@tcode/services";
import type { PluginUiHostScope } from "../app/pluginUiHostControllerContract.js";
import { buildPluginUiHostCapabilities } from "../domain/buildPluginUiHostCapabilities.js";
import type { UsePluginUiHostInput } from "./pluginUiHostTypes.js";
import { getPluginUiSessionActions } from "./pluginUiSessionActions.js";

/** 从原页面当前回调和原绑定scope读取能力；不存储另一份授权或会话状态。 */
export function readPluginUiHostCapabilities(
  input: UsePluginUiHostInput,
  services: IServiceAccessor,
  scope: PluginUiHostScope,
  canDownloadFile: boolean,
  surfaceStateKey?: string,
) {
  return buildPluginUiHostCapabilities({
    canSendFollowUpMessage: Boolean(input.interactions?.onSendFollowUpMessage),
    canUpdateModelContext: Boolean(input.interactions?.onUpdateModelContext),
    canSetWidgetState: true,
    canSample: Boolean(services.pluginUiSamplingService && getPluginUiSessionActions(scope)),
    canSubscribeResources: true,
    canDownloadFile,
    ...(scope.scope.kind === "surface"
      ? { surfaceId: scope.scope.surfaceId, surfaceStateKey }
      : {}),
  });
}
