import type { TCodeAgentWorkspaceTarget } from "./tcodeAgent.js";

/** 仅记录管理client已发出的探测地址；回调读取不能自行登记或冒用聊天owner。 */
export function createMcpProbeTargetRegistry() {
  const targets = new WeakMap<object, Map<string, TCodeAgentWorkspaceTarget>>();
  const key = (target: TCodeAgentWorkspaceTarget) =>
    target.workspaceIdentity?.trim() || target.workspacePath;
  return {
    remember(client: object, target: TCodeAgentWorkspaceTarget): void {
      let registered = targets.get(client);
      if (!registered) targets.set(client, (registered = new Map()));
      registered.set(key(target), {
        workspacePath: target.workspacePath,
        ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
        ...(target.remoteSessionId ? { remoteSessionId: target.remoteSessionId } : {}),
      });
    },
    resolve(
      client: object,
      target: TCodeAgentWorkspaceTarget,
    ): TCodeAgentWorkspaceTarget | undefined {
      const registered = targets.get(client)?.get(key(target));
      return registered?.workspacePath === target.workspacePath ? registered : undefined;
    },
  };
}
