import type { IServiceAccessor } from "@tcode/services";
import type { IPlatformService } from "@tcode/shared";
import type { PluginUiSessionScope } from "../contract.js";
import { acquireWorkspaceConnection } from "@/v4/workspaceConnectionRegistry.js";
import { attachPluginUiResourceDeltaFeed } from "./pluginUiResourceDeltaFeed.js";

/** 借用原workspace连接和会话投影，组合释放通知/订阅；不创建Runtime或缓存会话事实。 */
export function acquirePluginUiRuntimeLease(input: {
  scope: PluginUiSessionScope;
  services: IServiceAccessor;
  mediaUrl: IPlatformService["createLocalMediaPreviewUrl"];
  onStopped(): void;
}): () => void {
  const connection = acquireWorkspaceConnection(
    {
      workspacePath: input.scope.workspacePath,
      workspaceIdentity: input.scope.workspaceIdentity,
      ...(input.scope.remoteSessionId ? { remoteSessionId: input.scope.remoteSessionId } : {}),
    },
    input.services.tcodeAgentService,
    input.mediaUrl,
  );
  let release = () => connection.release();
  try {
    const lease = connection.layer.acquire(input.scope.sessionId);
    const offRestart = connection.transport.onRuntimeRestart(input.onStopped);
    const offLifecycle = connection.transport.onRuntimeLifecycle?.((state) => {
      if (state === "unavailable") input.onStopped();
    });
    release = () => {
      offRestart();
      offLifecycle?.();
      lease.release();
      connection.release();
    };
    const offFeed = attachPluginUiResourceDeltaFeed(lease.store, input.scope);
    return () => {
      offFeed();
      release();
    };
  } catch (error) {
    release();
    throw error;
  }
}
