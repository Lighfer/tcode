import type {
  ProjectTree,
  RemoteProjectHost,
  VirtualProject,
  ProjectSourceSnapshot,
} from "@/project-sidebar/contract.js";
import {
  buildRemoteWorkspaceIdentity,
  getRemoteWorkspaceHostIdentity,
  type RemoteWorkspaceSessionEntry,
} from "@tcode/shared";
import {
  buildWorkspaceSessionKey,
  createRemoteTargetFromSnapshot,
} from "@/lib/remoteWorkspaceHistory.js";

export const projectKey = (project: Pick<VirtualProject, "hostId" | "id">) =>
  JSON.stringify([project.hostId, project.id]);

const DAY = 86_400_000;
/** 空项目创建后的宽限期：刚建的项目还没来得及开会话，不算不再使用。 */
const EMPTY_GRACE_DAYS = 7;
const IDLE_DAYS = 90;

export type ProjectUnusedReason = "missing" | "empty" | "idle";
export type ProjectManagementFilter = "all" | "unused";
export type ProjectManagementSort = "lastActive" | "name" | "sessions";
/** delete = Host 软删除；entry = 只移除本机入口；null = 本页不能移除。 */
export type ProjectRemoval = "delete" | "entry" | null;

export interface ProjectManagementRow {
  key: string;
  sourceKey: string;
  entry?: RemoteWorkspaceSessionEntry;
  project: VirtualProject;
  entryId?: string;
  host?: RemoteProjectHost;
  /** 远程设备名；本地项目没有。 */
  deviceLabel?: string;
  /** 离线或未解析的远程项目没有任务事实，为 null。 */
  sessions: number | null;
  lastActiveAt: number | null;
  reason?: ProjectUnusedReason;
  idleMonths?: number;
  removal: ProjectRemoval;
}

/** 从既有Provider投影派生设置页，不读取服务或持久化第二份项目事实。 */
export function buildProjectManagementRows(input: {
  snapshots: readonly ProjectSourceSnapshot[];
  remoteEntries: readonly RemoteWorkspaceSessionEntry[] | undefined;
  canRemoveEntries: boolean;
  now: number;
}): ProjectManagementRow[] {
  const rows: ProjectManagementRow[] = input.snapshots.flatMap((snapshot) => {
    const local = snapshot.source.key === "local";
    const known = snapshot.online && !snapshot.error && !snapshot.loading;
    return snapshot.tree.projects
      .filter((project) => !project.deleted)
      .flatMap((original) => {
        const entry = !local
          ? input.remoteEntries?.find((candidate) => {
              const identity =
                candidate.workspaceIdentity?.trim() ||
                buildRemoteWorkspaceIdentity(
                  candidate.workspacePath,
                  createRemoteTargetFromSnapshot(candidate.target, {
                    password: null,
                    privateKeyPassphrase: null,
                  }),
                );
              return (
                getRemoteWorkspaceHostIdentity(identity) === snapshot.source.key &&
                original.roots.some((root) => root.rootPath === candidate.workspacePath)
              );
            })
          : undefined;
        if (!local && input.remoteEntries && !entry) return [];
        const project = { ...original, hostId: snapshot.source.key };
        const tasks = snapshot.tree.tasks.filter((task) => task.projectId === project.id);
        const fact = {
          sessions: tasks.length,
          lastActiveAt: tasks.length ? Math.max(...tasks.map((task) => task.updatedAt)) : null,
        };
        const host: RemoteProjectHost | undefined = !local
          ? { id: snapshot.source.key, kind: snapshot.source.target?.kind ?? "server" }
          : undefined;
        const removal: ProjectRemoval =
          local && !project.legacySingleRoot
            ? "delete"
            : entry && input.canRemoveEntries
              ? "entry"
              : null;
        return [
          {
            key: projectKey(project),
            project,
            sourceKey: snapshot.source.key,
            ...(entry ? { entryId: buildWorkspaceSessionKey(entry), entry } : {}),
            ...(host ? { host, deviceLabel: snapshot.source.label } : {}),
            sessions: known ? fact.sessions : null,
            lastActiveAt: known ? fact.lastActiveAt : null,
            removal,
            ...(known && removal && !project.pinned ? unusedReason(project, fact, input.now) : {}),
          },
        ];
      });
  });
  // 从未连接的保留入口同样可移除；此处仅投影本机历史，不伪造远端项目、会话或目录存在事实。
  const represented = new Set(rows.flatMap((row) => (row.entryId ? [row.entryId] : [])));
  for (const entry of input.remoteEntries ?? []) {
    const entryId = buildWorkspaceSessionKey(entry);
    if (represented.has(entryId)) continue;
    const identity =
      entry.workspaceIdentity?.trim() ||
      buildRemoteWorkspaceIdentity(
        entry.workspacePath,
        createRemoteTargetFromSnapshot(entry.target, {
          password: null,
          privateKeyPassphrase: null,
        }),
      );
    const hostId = getRemoteWorkspaceHostIdentity(identity);
    if (!hostId) continue;
    const label =
      entry.target.kind === "ssh"
        ? entry.target.host
        : entry.target.kind === "wsl"
          ? entry.target.distro || "WSL"
          : entry.target.container;
    const project: VirtualProject = {
      id: entryId,
      hostId,
      name: entry.workspacePath.split(/[\\/]/).filter(Boolean).at(-1) || entry.workspacePath,
      nameOverridden: false,
      roots: [
        {
          rootPath: entry.workspacePath,
          workspaceIdentity: identity,
          position: 0,
          isPrimary: true,
        },
      ],
      position: 0,
      pinned: false,
      deleted: false,
      createdAt: 0,
      updatedAt: entry.lastOpenedAt,
    };
    rows.push({
      key: projectKey(project),
      sourceKey: hostId,
      entryId,
      entry,
      project,
      host: { id: hostId, kind: entry.target.kind },
      deviceLabel: label,
      sessions: null,
      lastActiveAt: null,
      removal: input.canRemoveEntries ? "entry" : null,
    });
  }
  return rows;
}

function unusedReason(
  project: VirtualProject,
  fact: { sessions: number; lastActiveAt: number | null },
  now: number,
): Pick<ProjectManagementRow, "reason" | "idleMonths"> {
  if (project.primaryRootStatus === "missing") return { reason: "missing" };
  if (!fact.sessions)
    return project.createdAt > 0 && now - project.createdAt > EMPTY_GRACE_DAYS * DAY
      ? { reason: "empty" }
      : {};
  const idleDays = (now - (fact.lastActiveAt ?? now)) / DAY;
  return idleDays > IDLE_DAYS ? { reason: "idle", idleMonths: Math.floor(idleDays / 30) } : {};
}

export function selectProjectManagementRows(
  rows: readonly ProjectManagementRow[],
  options: { query: string; filter: ProjectManagementFilter; sort: ProjectManagementSort },
): ProjectManagementRow[] {
  const query = options.query.trim().toLowerCase();
  const byName = (left: ProjectManagementRow, right: ProjectManagementRow) =>
    left.project.name.localeCompare(right.project.name) || left.key.localeCompare(right.key);
  return rows
    .filter((row) => options.filter === "all" || row.reason)
    .filter(
      (row) =>
        !query ||
        [row.project.name, row.deviceLabel ?? "", ...row.project.roots.map((r) => r.rootPath)].some(
          (text) => text.toLowerCase().includes(query),
        ),
    )
    .sort((left, right) => {
      if (options.sort === "sessions")
        return (right.sessions ?? -1) - (left.sessions ?? -1) || byName(left, right);
      if (options.sort === "lastActive")
        return (right.lastActiveAt ?? -1) - (left.lastActiveAt ?? -1) || byName(left, right);
      return byName(left, right);
    });
}

export function summarizeUnusedProjects(rows: readonly ProjectManagementRow[]) {
  const count = (reason: ProjectUnusedReason) => rows.filter((row) => row.reason === reason).length;
  const summary = { missing: count("missing"), empty: count("empty"), idle: count("idle") };
  return { total: summary.missing + summary.empty + summary.idle, ...summary };
}

/** 确认对话框按设备拆分：本机项目软删除，远程项目只从本机移除。 */
export function summarizeProjectRemoval(rows: readonly ProjectManagementRow[]) {
  const devices = new Map<
    string,
    { hostId: string; host?: RemoteProjectHost; label?: string; count: number }
  >();
  for (const row of rows) {
    const device = devices.get(row.project.hostId) ?? {
      hostId: row.project.hostId,
      ...(row.host ? { host: row.host } : {}),
      ...(row.deviceLabel ? { label: row.deviceLabel } : {}),
      count: 0,
    };
    device.count++;
    devices.set(row.project.hostId, device);
  }
  return {
    sessions: rows.reduce((sum, row) => sum + (row.sessions ?? 0), 0),
    devices: [...devices.values()].sort(
      (left, right) => Number(left.hostId !== "local") - Number(right.hostId !== "local"),
    ),
  };
}

/** 可恢复的只有本 Host 的软删除项目；远程入口移除后不保留，重新添加走远程项目选择器。 */
export function selectRemovedProjects(tree: ProjectTree): VirtualProject[] {
  return tree.projects
    .filter((project) => project.deleted && project.hostId === "local" && !project.legacySingleRoot)
    .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
}

/** 简易 intl 不支持复数；数量为 1 时改用 `<id>One` 文案，其余共用 `{count}` 文案。 */
export function formatCountMessage(
  intl: {
    formatMessage(descriptor: { id: string }, values?: Record<string, string | number>): string;
  },
  id: string,
  count: number,
  values: Record<string, string | number> = {},
): string {
  return intl.formatMessage({ id: count === 1 ? `${id}One` : id }, { count, ...values });
}
