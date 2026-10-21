import type { DatabaseSync } from "node:sqlite";
import { parseRemoteWorkspaceIdentity, resolveWorkspaceKey } from "@tcode/shared";

interface WorkspaceRef {
  workspacePath: string;
  workspaceIdentity?: string;
}
interface TaskRef extends WorkspaceRef {
  taskId: string;
}

/**
 * 只在原远端持库服务启用兼容。完整身份中的路径必须与实际 cwd 一致，
 * 防止一个工作区的身份被借来读取另一个目录的旧任务；本机索引从不调用此回退。
 */
function remotePath(ref: WorkspaceRef): boolean {
  const identity = ref.workspaceIdentity?.trim();
  if (!identity) return false;
  const parsed = parseRemoteWorkspaceIdentity(identity);
  if (!parsed) throw new Error("远端任务身份无效");
  const path = `/${ref.workspacePath
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "")}`;
  if (parsed.workspacePath !== path) throw new Error("远端任务身份与目录不一致");
  return true;
}

/**
 * 每次使用同一任务事实库解析，不保存身份副本，也不迁移历史主键。
 * 新旧记录同 ID 时无法无歧义地表示为一个外部地址，因此写入前明确拒绝。
 */
export function resolveRemoteTaskStorageRef<T extends TaskRef>(db: DatabaseSync, ref: T): T {
  if (!remotePath(ref)) return ref;
  const rows = db
    .prepare(`SELECT workspace_key FROM tasks WHERE task_id=? AND
    (workspace_key=? OR (workspace_key=? AND COALESCE(TRIM(workspace_identity),'')=''))`)
    .all(ref.taskId, resolveWorkspaceKey(ref), ref.workspacePath);
  if (rows.length > 1) throw new Error("远端任务存在重复身份，请先处理冲突记录");
  return rows[0]?.workspace_key === ref.workspacePath
    ? { ...ref, workspaceIdentity: undefined }
    : ref;
}

/** 范围查询只增加同 cwd 的旧路径键，其他 SSH、WSL 或容器身份仍由原 SQL 排除。 */
export function expandRemoteWorkspaceScopes<T extends WorkspaceRef>(scopes: readonly T[]): T[] {
  return scopes.flatMap((ref) =>
    remotePath(ref) ? [ref, { ...ref, workspaceIdentity: undefined }] : [ref],
  );
}
