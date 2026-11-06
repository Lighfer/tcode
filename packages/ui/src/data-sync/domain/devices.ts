import { getRemoteWorkspaceHostIdentity, type RemoteWorkspaceSessionEntry } from "@tcode/shared";
import type { RemoteWorkspaceSession } from "@/store/remoteWorkspaceSessionStore.js";
import {
  resolveRemoteWorkspaceSessionIdentity,
  formatRemoteWorkspaceHeaderHostLabel,
  formatRemoteWorkspaceTargetSubtitle,
} from "@/lib/remoteWorkspaceHistory.js";

/** 历史只负责展示，路由必须取现有连接注册表；不从路径捏造连接ID。 */
export function projectDataSyncDevices(
  history: readonly RemoteWorkspaceSessionEntry[],
  bindings: Readonly<Record<string, string>>,
  sessions: Readonly<Record<string, RemoteWorkspaceSession>>,
) {
  const devices = new Map<
    string,
    {
      key: string;
      hostIdentity: string | undefined;
      name: string;
      description: string;
      remoteKind: RemoteWorkspaceSessionEntry["target"]["kind"];
      session: RemoteWorkspaceSession | undefined;
    }
  >();
  for (const entry of history) {
    const identity = resolveRemoteWorkspaceSessionIdentity(entry);
    const hostIdentity = getRemoteWorkspaceHostIdentity(identity) ?? undefined;
    const key = hostIdentity ?? identity;
    const session = sessions[bindings[identity] ?? ""];
    // 同一主机多个工作区复用用户配置，优先选择实际已连接的载体。
    if (devices.get(key)?.session || (devices.has(key) && !session)) continue;
    devices.set(key, {
      key,
      hostIdentity,
      session,
      name: formatRemoteWorkspaceHeaderHostLabel(entry.target),
      description: formatRemoteWorkspaceTargetSubtitle(entry.target),
      remoteKind: entry.target.kind,
    });
  }
  return [...devices.values()];
}
