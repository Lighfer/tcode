import type { RemoteWorkspaceSessionEntry } from "@tcode/shared";
import {
  formatRemoteWorkspaceHeaderHostLabel,
  formatRemoteWorkspaceTargetSubtitle,
  resolveRemoteWorkspaceSessionIdentity,
} from "@/lib/remoteWorkspaceHistory.js";

interface ConnectionRecency {
  key: string;
  online: boolean;
  lastUsedAt: number;
}

/** 首次按在线、最近使用排序；打开期间冻结已有位置，新记录置顶并移除已删除记录。 */
export function reconcileRemoteConnectionOrder(
  previous: readonly string[] | null,
  connections: readonly ConnectionRecency[],
): readonly string[] {
  if (!previous)
    return connections
      .map((connection, index) => ({ connection, index }))
      .sort(
        (left, right) =>
          Number(right.connection.online) - Number(left.connection.online) ||
          right.connection.lastUsedAt - left.connection.lastUsedAt ||
          left.index - right.index,
      )
      .map(({ connection }) => connection.key);
  const known = new Set(previous),
    present = new Set(connections.map((connection) => connection.key));
  const added = connections.map((connection) => connection.key).filter((key) => !known.has(key));
  const kept = previous.filter((key) => present.has(key));
  return added.length === 0 && kept.length === previous.length ? previous : [...added, ...kept];
}

/** 搜索规则沿上游列表：首尾空白忽略，任一展示字段不区分大小写包含即命中。 */
export function matchesRemoteConnectionSearch(
  query: string,
  fields: readonly (string | undefined)[],
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return !needle || fields.some((field) => field?.toLocaleLowerCase().includes(needle));
}

/** 历史不是在线事实；只按当前窗口真实 identity 绑定读取已注册连接。 */
export function projectRemoteConnectionHistory(
  history: readonly RemoteWorkspaceSessionEntry[],
  bindings: Readonly<Record<string, string>>,
  sessions: Readonly<Record<string, unknown>>,
) {
  return history.map((entry) => {
    const key = resolveRemoteWorkspaceSessionIdentity(entry),
      { target } = entry;
    const targetFields =
      target.kind === "ssh"
        ? [target.host, target.username, String(target.port ?? 22), target.sshConfigAlias]
        : target.kind === "wsl"
          ? [target.distro, target.user]
          : [target.container];
    return {
      key,
      online: Boolean(sessions[bindings[key] ?? ""]),
      lastUsedAt: entry.lastOpenedAt,
      name: formatRemoteWorkspaceHeaderHostLabel(target),
      description: formatRemoteWorkspaceTargetSubtitle(target),
      workspacePath: entry.workspacePath,
      searchFields: [...targetFields, entry.workspacePath],
    };
  });
}
