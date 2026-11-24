import type { PluginSandboxHandle } from "@tcode/shared/mcp-apps";
import type { PluginUiAppTools } from "./pluginUiAppTools.js";
import type { PluginUiHostBridge } from "./pluginUiHostBridge.js";
import type { PluginUiHostControllerDeps } from "./pluginUiHostControllerContract.js";
import type { PluginUiResourceSubscriptions } from "./pluginUiResourceSubscriptions.js";

/** 为宿主控制器安装资源变更通知与 App 工具调用转发监听。 */
export function registerControllerResourceNotifications(params: {
  deps: PluginUiHostControllerDeps;
  prepared: PluginSandboxHandle;
  resources: PluginUiResourceSubscriptions;
  appTools: PluginUiAppTools | null;
  getBridge: () => PluginUiHostBridge | null;
  isAttached: () => boolean;
  isDisposed: () => boolean;
  isRecycling: () => boolean;
  markClosedDuringRecycle: () => void;
}): (() => void) | null {
  const {
    deps,
    prepared,
    resources,
    appTools,
    getBridge,
    isAttached,
    isDisposed,
    isRecycling,
    markClosedDuringRecycle,
  } = params;

  return (
    deps.resourceNotifications?.register(
      prepared.instance.generation,
      {
        notifyInstanceClosed: () => {
          if (isRecycling()) markClosedDuringRecycle();
          else if (!isDisposed()) deps.onInstanceClosed?.();
        },
        notifyResourceUpdated: (uri) => {
          const active = getBridge();
          if (!active || !isAttached() || !resources.has(uri)) return;
          void active
            .notification({ method: "notifications/resources/updated", params: { uri } })
            .catch(() => undefined);
        },
        notifyResourceListChanged: () => {
          const active = getBridge();
          if (!active || !isAttached()) return;
          void active
            .notification({ method: "notifications/resources/list_changed", params: {} })
            .catch(() => undefined);
        },
        notifyAppToolCall: (call) => {
          const active = getBridge();
          if (!active || !isAttached()) return;
          appTools?.execute(active, call);
        },
      },
      prepared.instance,
    ) ?? null
  );
}

/** 宿主代表面板发起一次性 server 工具调用，并维护进行中调用集合与忙碌通知。 */
export async function executeControllerPanelToolCall(params: {
  disposed: boolean;
  pluginScope: () => Parameters<PluginUiHostControllerDeps["bridge"]["callTool"]>[0] extends infer T
    ? Omit<T, "toolName" | "arguments" | "callId">
    : never;
  createCallId: () => string;
  activeCalls: Set<string>;
  deps: PluginUiHostControllerDeps;
  toolName: string;
  args?: Record<string, unknown>;
}) {
  const { disposed, pluginScope, createCallId, activeCalls, deps, toolName, args } = params;
  if (disposed) throw new Error("MCP App instance was closed");
  const scope = pluginScope();
  const callId = createCallId();
  activeCalls.add(callId);
  deps.onBusyChange?.();
  try {
    return await deps.bridge.callTool({
      ...scope,
      toolName,
      ...(args ? { arguments: args } : {}),
      callId,
    });
  } finally {
    activeCalls.delete(callId);
    deps.onBusyChange?.();
  }
}
