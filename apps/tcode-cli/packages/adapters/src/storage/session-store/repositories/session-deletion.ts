import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  SessionDeletionReference,
  SessionDeletionSnapshot,
  SessionId,
} from "@tcode/contracts";
import { listOwnedSessionTrees, purgeSessions } from "./sessions.js";

/** 所有进程共享删除屏障。进程存在但状态不明时保守拒绝，不用超时猜它已经退出。 */
export function inspectSessionDeletion(
  db: DatabaseSync,
  root: SessionId,
  ownerId: string,
): SessionDeletionSnapshot {
  const receipt = db
    .prepare(
      "select session_id,retained_artifacts,state from session_purge where root_id=? order by session_id",
    )
    .all(root) as Array<{ session_id: SessionId; retained_artifacts: string; state: string }>;
  const ids = receipt.length
    ? receipt.map((row) => row.session_id)
    : (listOwnedSessionTrees(db, [root]).get(root) ?? []);
  const inside = new Set<string>(ids);
  const forks: SessionDeletionSnapshot["forks"] = [];
  if (ids.length) {
    for (const row of db
      .prepare(
        "select id as sessionId,title,parent_id from session where not exists(select 1 from session_purge where session_id=session.id) order by id",
      )
      .iterate() as Iterable<{ sessionId: SessionId; title: string; parent_id: string | null }>) {
      if (row.parent_id && inside.has(row.parent_id) && !inside.has(row.sessionId))
        forks.push({ sessionId: row.sessionId, title: row.title });
    }
  }
  const references = new Map<string, SessionDeletionReference>();
  // 引用可能藏在旧分支、输入队列、工具结果或工作流元数据，不能只按 fork 谱系查。
  const sources = [
    ["part", "session_id", "data"],
    ["message", "session_id", "data"],
    ["session_input", "session_id", "payload"],
    ["session_entry", "session_id", "data"],
    ["session", "id", "revert"],
    ["input_history", "session_id", "attachments"],
  ] as const;
  const queries = sources.map(
    ([table, id, data]) =>
      `select t.${id} as session_id,t.${data} as body,s.title from ${table} t join session s on s.id=t.${id} where not exists(select 1 from session_purge where session_id=s.id) and instr(t.${data}, 'tcode-artifact://')>0`,
  );
  // 工作流 journal 里的产物不一定进入消息 part，必须沿 run 的会话归属检查。
  for (const [table, owner, columns] of [
    ["dwf_run", null, ["args_json", "result_json", "failure_json"]],
    ["workflow_run", null, ["args_json", "stats_json", "failure_json"]],
    ["dwf_node", "dwf_run", ["input_json", "result_json", "error_json"]],
    ["dwf_event", "dwf_run", ["payload_json"]],
    ["dwf_actor", "dwf_run", ["persona_json"]],
    ["workflow_activity", "workflow_run", ["prompt", "opts_json", "result_json", "error_json"]],
    ["workflow_event", "workflow_run", ["payload_json"]],
  ] as const) {
    const body = columns.map((column) => `coalesce(t.${column},'')`).join(" || ' ' || ");
    queries.push(
      `select s.id as session_id,${body} as body,s.title from ${table} t ${owner ? `join ${owner} r on r.id=t.run_id` : ""} join session s on s.id=${owner ? "r" : "t"}.parent_session_id where not exists(select 1 from session_purge where session_id=s.id) and instr(${body},'tcode-artifact://')>0`,
    );
  }
  for (const query of queries) {
    const rows = db.prepare(query).iterate() as Iterable<{
      session_id: SessionId;
      body: string;
      title: string;
    }>;
    for (const row of rows) {
      if (inside.has(row.session_id)) continue;
      for (const match of row.body.matchAll(/tcode-artifact:\/\/([^/"\\\s]+)\/([^"\\\s/?#]+)/g)) {
        let sessionId: SessionId;
        let artifactId: string;
        try {
          sessionId = decodeURIComponent(match[1]!) as SessionId;
          artifactId = decodeURIComponent(match[2]!);
        } catch {
          continue;
        }
        if (!inside.has(sessionId)) continue;
        const key = `${sessionId}/${artifactId}`;
        const entry = references.get(key) ?? { sessionId, artifactId, referrers: [] };
        if (!entry.referrers.some((ref) => ref.sessionId === row.session_id))
          entry.referrers.push({ sessionId: row.session_id, title: row.title });
        references.set(key, entry);
      }
    }
  }
  if (receipt.length) {
    for (const row of receipt) {
      for (const artifactId of JSON.parse(row.retained_artifacts) as string[]) {
        const key = `${row.session_id}/${artifactId}`;
        if (!references.has(key))
          references.set(key, { sessionId: row.session_id, artifactId, referrers: [] });
      }
    }
  }
  let foreignRuntime = false;
  const localRuntimeIds: SessionId[] = [];
  for (const row of db
    .prepare("select session_id,owner_id,process_id from session_runtime_presence")
    .all() as Array<{ session_id: string; owner_id: string; process_id: number }>) {
    if (!inside.has(row.session_id)) continue;
    if (row.owner_id === ownerId) {
      localRuntimeIds.push(row.session_id as SessionId);
      continue;
    }
    let alive = true;
    try {
      process.kill(row.process_id, 0);
    } catch (error) {
      alive = (error as NodeJS.ErrnoException).code !== "ESRCH";
    }
    if (alive) foreignRuntime = true;
    else
      db.prepare("delete from session_runtime_presence where session_id=? and owner_id=?").run(
        row.session_id,
        row.owner_id,
      );
  }
  const pendingWork =
    !receipt.length &&
    ids.some((id) =>
      Boolean(
        db
          .prepare("select 1 from session_input where session_id=? and status='admitted' limit 1")
          .get(id) ||
        db
          .prepare("select 1 from session_target where session_id=? and status='active' limit 1")
          .get(id),
      ),
    );
  const orderedReferences = [...references.values()].sort((a, b) =>
    `${a.sessionId}/${a.artifactId}`.localeCompare(`${b.sessionId}/${b.artifactId}`),
  );
  for (const ref of orderedReferences)
    ref.referrers.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
  const facts = ids.map((id) =>
    db.prepare("select id,time_updated from session where id=?").get(id),
  );
  const revision = createHash("sha256")
    .update(JSON.stringify({ ids, facts, forks, references: orderedReferences, pendingWork }))
    .digest("hex");
  const workspace =
    db
      .prepare("select directory as path,workspace_id as identity from session where id=?")
      .get(root) ??
    db
      .prepare(
        "select workspace_path as path,workspace_identity as identity from session_purge where session_id=?",
      )
      .get(root);
  return {
    workspacePath: workspace?.path as string | undefined,
    workspaceIdentity: (workspace?.identity ?? undefined) as string | undefined,
    revision,
    sessionIds: ids,
    forks,
    references: orderedReferences,
    foreignRuntime,
    localRuntimeIds,
    pendingWork,
    deleting: receipt.some((row) => row.state === "deleting"),
    completed: receipt.length > 0 && receipt.every((row) => row.state === "deleted"),
  };
}

export function beginSessionDeletion(
  db: DatabaseSync,
  root: SessionId,
  ownerId: string,
  revision: string,
  operationId: string,
  retained: Array<{ sessionId: SessionId; artifactId: string }>,
): void {
  db.exec("begin immediate");
  try {
    const snapshot = inspectSessionDeletion(db, root, ownerId);
    if (snapshot.foreignRuntime || snapshot.pendingWork)
      throw Object.assign(new Error("session-data.running"), { code: "running" });
    if (!snapshot.deleting && !snapshot.completed) {
      if (snapshot.revision !== revision || !snapshot.sessionIds.length)
        throw Object.assign(new Error("session-data.changed"), { code: "changed" });
      const insert = db.prepare(
        "insert into session_purge(session_id,root_id,operation_id,retained_artifacts,workspace_path,workspace_identity,state) values(?,?,?,?,?,?,'deleting')",
      );
      for (const id of snapshot.sessionIds)
        insert.run(
          id,
          root,
          operationId,
          JSON.stringify(
            retained.filter((ref) => ref.sessionId === id).map((ref) => ref.artifactId),
          ),
          snapshot.workspacePath ?? "",
          snapshot.workspaceIdentity ?? null,
        );
    }
    db.exec("commit");
  } catch (error) {
    db.exec("rollback");
    throw error;
  }
}

export function completeSessionDeletion(db: DatabaseSync, root: SessionId): void {
  // 文件已清理后才删除正文。凭据独立于 session，重启和旧 create/upsert 不能复活同一 ID。
  const ids = db
    .prepare("select session_id from session_purge where root_id=?")
    .all(root) as Array<{ session_id: SessionId }>;
  purgeSessions(
    db,
    ids.map((row) => row.session_id),
  );
  db.prepare("update session_purge set state='deleted' where root_id=?").run(root);
}
