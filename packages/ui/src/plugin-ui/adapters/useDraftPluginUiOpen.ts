import { useEffect } from "react";
import type { OpenPluginUiSideTabRequest } from "@/plugin-ui/contract.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";

/** 根草稿ready后消费一次性面板意图；会话及PTY等资源仍由原owner持有。 */
export function useDraftPluginUiOpen({
  workspacePath,
  workspaceIdentity,
  primary,
  focused,
  sessionId,
  readOnly,
  runtimeReady,
  effectiveSessionId,
  open,
}: {
  workspacePath: string;
  workspaceIdentity?: string;
  primary: boolean;
  focused: boolean;
  sessionId: string | null;
  readOnly: boolean;
  runtimeReady: boolean;
  effectiveSessionId: string | null;
  open?: ((request: OpenPluginUiSideTabRequest) => void) | null;
}) {
  const request = useTCodeSessionStore(
    (store) => store.getWorkspaceState(workspacePath, workspaceIdentity).pluginUiOpenRequest,
  );
  const invalidationVersion = useTCodeSessionStore(
    (store) =>
      store.getWorkspaceState(workspacePath, workspaceIdentity).draftRuntimeInvalidationVersion,
  );
  useEffect(() => {
    if (!request || !primary || !focused || sessionId !== null || readOnly) return;
    const store = useTCodeSessionStore.getState();
    if (store.getWorkspaceState(workspacePath, workspaceIdentity).pluginUiOpenRequest !== request)
      return;
    if (request.invalidationVersion !== invalidationVersion) {
      store.clearPluginUiOpenRequest(workspacePath, request.requestId, workspaceIdentity);
      return;
    }
    if (!runtimeReady || !effectiveSessionId || !open) return;
    // 先清除再触发视图打开；effect重放及新请求到达均不能重复消费旧意图。
    store.clearPluginUiOpenRequest(workspacePath, request.requestId, workspaceIdentity);
    const { requestId: _requestId, invalidationVersion: _version, ...surface } = request;
    open({ ...surface, parentSessionId: effectiveSessionId });
  }, [
    request,
    primary,
    focused,
    sessionId,
    readOnly,
    workspacePath,
    workspaceIdentity,
    invalidationVersion,
    runtimeReady,
    effectiveSessionId,
    open,
  ]);
}
