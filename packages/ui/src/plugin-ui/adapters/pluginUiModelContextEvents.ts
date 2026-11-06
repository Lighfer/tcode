import { useCallback, useEffect, useState } from "react";
import { buildPluginUiSessionKey, type PluginUiSessionScope } from "@/plugin-ui/contract.js";
import type { PluginUiModelContext } from "@/plugin-ui/domain/pluginUiModelContext.js";

// 接收端登记不保存草稿：Composer hook 是唯一 owner；卸载立即撤销投递能力。
const receivers = new Map<
  string,
  { receive: (context: PluginUiModelContext) => void; clear?: () => void }
>();

export function registerPluginUiModelContextReceiver(
  scope: PluginUiSessionScope,
  receive: (context: PluginUiModelContext) => void,
  clear?: () => void,
): () => void {
  const key = buildPluginUiSessionKey(scope);
  const receiver = { receive, clear };
  receivers.set(key, receiver);
  return () => {
    if (receivers.get(key) === receiver) receivers.delete(key);
  };
}

/** 草稿Runtime真正失效时只通知当前Composer清理其局部上下文，不保存第二份待发送数据。 */
export function clearPluginUiModelContexts(scope: PluginUiSessionScope): void {
  receivers.get(buildPluginUiSessionKey(scope))?.clear?.();
}

/** 修复：window 事件只按 sessionId 过滤，会把相同 session 的上下文投给其它 workspace。 */
export function dispatchPluginUiModelContextAdd(
  scope: PluginUiSessionScope,
  context: PluginUiModelContext,
): boolean {
  const receive = receivers.get(buildPluginUiSessionKey(scope));
  if (!receive || scope.sessionId !== context.sessionId) return false;
  receive.receive(context);
  return true;
}

export function usePluginUiModelContexts(
  input: Omit<PluginUiSessionScope, "sessionId"> & {
    sessionId: string | null;
    /** 输入框不可编辑或不是当前接收者时暂停登记，不清空已有草稿上下文。 */
    enabled?: boolean;
  },
): {
  contexts: readonly PluginUiModelContext[];
  hasContexts: boolean;
  removeContext: (id: string, expected?: PluginUiModelContext) => void;
  clearContexts: () => void;
} {
  const [contexts, setContexts] = useState<readonly PluginUiModelContext[]>([]);
  const key = input.sessionId
    ? buildPluginUiSessionKey({ ...input, sessionId: input.sessionId })
    : null;
  const { sessionId, workspacePath, workspaceIdentity, enabled = true } = input;
  useEffect(() => {
    setContexts([]);
  }, [key]);
  useEffect(() => {
    if (!sessionId || !enabled) return;
    return registerPluginUiModelContextReceiver(
      { workspacePath, workspaceIdentity, sessionId },
      (context) => {
        setContexts((items) => {
          const index = items.findIndex((item) => item.id === context.id);
          return index < 0
            ? [...items, context]
            : items.map((item) => (item.id === context.id ? context : item));
        });
      },
      () => setContexts([]),
    );
  }, [sessionId, workspacePath, workspaceIdentity, enabled]);
  const removeContext = useCallback(
    // 发送接纳只清理冻结的原对象；同来源在等待期间更新后的对象属于下一次输入。
    (id: string, expected?: PluginUiModelContext) =>
      setContexts((items) =>
        items.filter((item) => item.id !== id || (expected !== undefined && item !== expected)),
      ),
    [],
  );
  const clearContexts = useCallback(() => setContexts([]), []);
  return { contexts, hasContexts: contexts.length > 0, removeContext, clearContexts };
}
