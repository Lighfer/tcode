import type { DatabaseSync } from "node:sqlite";
import {
  PROJECT_IDENTITY_UPGRADE_ENTRY,
  SESSION_ENTRY_EXECUTION_STATE,
  projectIdentityUpgradeSchema,
  type RebindSessionProjectIdentityInput,
} from "@tcode/contracts";

/** 仅迁移经调用方验证归属的单条会话；BEGIN到结算不让出连接事务所有权。 */
export function rebindSessionProjectIdentity(
  db: DatabaseSync,
  input: RebindSessionProjectIdentityInput,
): boolean {
  db.exec("begin immediate");
  try {
    const markerId = `${input.sessionID}:project-identity-v2`;
    const changed = db
      .prepare(`
      update session set project_id = ?
      where id = ? and project_id = ? and workspace_id is ? and directory = ? and path is ?
    `)
      .run(
        input.projectID,
        input.sessionID,
        input.expectedProjectID,
        input.expectedWorkspaceID,
        input.expectedDirectory,
        input.expectedPath,
      );
    if (Number(changed.changes) !== 1) {
      db.exec("commit");
      return false;
    }
    const marker = db
      .prepare("select session_id, data from session_entry where id = ?")
      .get(markerId);
    if (marker) {
      const fact = projectIdentityUpgradeSchema.parse(JSON.parse(String(marker.data)));
      if (
        marker.session_id !== input.sessionID ||
        fact.projectID !== input.projectID ||
        fact.fromProjectID !== input.expectedProjectID
      )
        throw new Error("项目身份迁移记录与当前会话不一致");
    }
    // 无session_id的旧历史没有可证明的项目归属；不能按碰撞旧ID批量认领。
    db.prepare(
      "update input_history set project_id = ? where session_id = ? and project_id = ?",
    ).run(input.projectID, input.sessionID, input.expectedProjectID);
    const execution = db
      .prepare(
        "select id, time_updated, data from session_entry where session_id = ? and type = ? order by time_created desc, rowid desc limit 1",
      )
      .get(input.sessionID, SESSION_ENTRY_EXECUTION_STATE);
    const now = Date.now();
    // 与CAS同事务保存来源边界，不能出现新ID已生效而旧mode约束尚未落盘的窗口。
    db.prepare(
      "insert into session_entry (id, session_id, type, time_created, time_updated, data) values (?, ?, ?, ?, ?, ?) on conflict(id) do nothing",
    ).run(
      markerId,
      input.sessionID,
      PROJECT_IDENTITY_UPGRADE_ENTRY,
      now,
      now,
      JSON.stringify({
        version: 2,
        fromProjectID: input.expectedProjectID,
        projectID: input.projectID,
        legacyModeSource: "unverified",
        migratedAt: now,
        executionStateBoundary: execution
          ? {
              id: execution.id,
              timeUpdated: execution.time_updated,
              data: JSON.parse(String(execution.data)),
            }
          : null,
      }),
    );
    db.exec("commit");
    return true;
  } catch (error) {
    db.exec("rollback");
    throw error;
  }
}
