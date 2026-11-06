import { buildPluginUiHostContext } from "../domain/buildPluginUiHostContext.js";
import { readPluginUiStyleVariables } from "./readPluginUiStyleVariables.js";
import type { UsePluginUiHostInput } from "./pluginUiHostTypes.js";
import { MCP_APPS_HOST_VISIBILITY_CONTEXT_KEY } from "@tcode/shared/mcp-apps";

/** 初始与后续投影共用DOM样式；visible只取PagePlane事实，缺省false，不以guest的document.visible推断。 */
export function readPluginUiHostContext(input: UsePluginUiHostInput, visible = false) {
  return {
    ...buildPluginUiHostContext({
      theme: input.theme,
      locale: input.locale,
      displayMode: input.displayMode,
      width: input.width,
      titleBar: input.titleBar,
      availableDisplayModes: input.availableDisplayModes,
      styleVariables: readPluginUiStyleVariables(),
    }),
    [MCP_APPS_HOST_VISIBILITY_CONTEXT_KEY]: { visible },
  };
}

/** 只比较需要更新hostContext的输入；可见性由PagePlane单独通知，不复制为表单状态。 */
export function pluginUiHostContextInputs(input: UsePluginUiHostInput): string {
  return JSON.stringify([
    input.theme,
    input.locale,
    input.displayMode,
    input.width,
    input.titleBar,
    input.availableDisplayModes,
    input.presentation.preferredDisplayMode,
  ]);
}
