import type { DatabaseSync } from "node:sqlite";

/**
 * 按项目 ID 读取名称，只查被引用的那一行，不加载全部项目：每条会话命令都会经由
 * resolveSessionDirectories 读取，耗时不能随项目数量增长。
 * 软删除的项目仍返回名称，因为会话在被移动前仍属于它；项目行不存在时返回 null。
 */
export function readProjectName(db: DatabaseSync, projectId: string): string | null {
  const row = db.prepare("SELECT name FROM projects WHERE project_id=?").get(projectId);
  return row ? String(row.name) : null;
}
