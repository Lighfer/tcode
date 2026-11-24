import { isRemoteWorkspaceIdentity } from "@tcode/shared";

export interface SessionWorkspaceRefLike {
  workspacePath: string;
  workspaceIdentity?: string;
  workspaceKey?: string;
}

export interface SessionOwnershipWorkspace {
  workspacePath: string;
  workspaceIdentity?: string;
  /** 本地受管 worktree 快照保留了 cwd 时带出执行目录，供 task index 在无预留行时兜底记录 root_path。 */
  cwd?: string;
}

/**
 * 从协议层会话 `workspace` 引用中解析宿主侧归属工作区。
 *
 * 本地受管 worktree 的执行目录可能出现在 `workspacePath` 而项目归属键在 `workspaceKey`；
 * 若直接把前者交给只读 `workspaceIdentity || workspacePath` 的 `resolveWorkspaceKey`，
 * 会导致任务索引写入 worktree 子目录并丢失 `project_task_admissions` 对账。
 */
export function resolveSessionOwnershipWorkspace(
  workspace: SessionWorkspaceRefLike,
): SessionOwnershipWorkspace {
  const explicitIdentity = workspace.workspaceIdentity?.trim();
  const rawKey = workspace.workspaceKey?.trim();
  const identity =
    explicitIdentity || (rawKey && isRemoteWorkspaceIdentity(rawKey) ? rawKey : undefined);

  if (identity) {
    return {
      workspacePath: workspace.workspacePath,
      workspaceIdentity: identity,
    };
  }

  if (rawKey && rawKey !== workspace.workspacePath) {
    return {
      workspacePath: rawKey,
      cwd: workspace.workspacePath,
    };
  }

  return {
    workspacePath: rawKey || workspace.workspacePath,
  };
}
