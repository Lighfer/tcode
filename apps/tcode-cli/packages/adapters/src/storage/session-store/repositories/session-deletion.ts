import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  SessionDeletionReference,
  SessionDeletionSnapshot,
  SessionId,
} from "@tcode/contracts";
import { listOwnedSessionTrees, purgeSessions } from "./sessions.js";

/** 单个根的删除预检目标。 */
export interface SessionDeletionInspectTarget {
  root: SessionId;
  /**
   * false 表示调用方已确认该根的 owned tree 没有任何 artifact 文件，可以跳过引用扫描；
   * 删除凭据里仍有保留附件时照样扫描。缺省为 true（保守扫描）。
   */
  scanArtifactReferences?: boolean;
}

/** 引用可能藏在旧分支、输入队列、工具结果或工作流元数据，不能只按 fork 谱系查。 */
function artifactReferenceQueries(): string[] {
  const sources = [
    ["part", "session_id", "data"],
    ["message", "session_id", "data"],
    ["session_input", "session_id", "payload"],
    ["session_entry", "session_id", "data"],
    ["session", "id", "revert"],
    ["input_history", "session_id", "attachments"],
  ] as const;
  const queries: string[] = sources.map(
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
  return queries;
}

/** 所有进程共享删除屏障。进程存在但状态不明时保守拒绝，不用超时猜它已经退出。 */
export function inspectSessionDeletion(
  db: DatabaseSync,
  root: SessionId,
  ownerId: string,
  options: { scanArtifactReferences?: boolean } = {},
): SessionDeletionSnapshot {
  return inspectSessionDeletions(db, [{ root, ...options }], ownerId)[0]!;
}

/**
 * 一批根的删除预检，结果按入参顺序，与逐个调用 inspectSessionDeletion 对同一数据完全一致。
 * fork、presence 与引用 SQL 对整批只跑一遍，命中按被引用会话归属到各自根。
 */
export function inspectSessionDeletions(
  db: DatabaseSync,
  targets: readonly SessionDeletionInspectTarget[],
  ownerId: string,
): SessionDeletionSnapshot[] {
  const receiptQuery = db.prepare(
    "select session_id,retained_artifacts,state from session_purge where root_id=? order by session_id",
  );
  const roots = targets.map((target) => {
    const receipt = receiptQuery.all(target.root) as Array<{
      session_id: SessionId;
      retained_artifacts: string;
      state: string;
    }>;
    const ids = receipt.length
      ? receipt.map((row) => row.session_id)
      : (listOwnedSessionTrees(db, [target.root]).get(target.root) ?? []);
    const retainedInReceipt = receipt.some(
      (row) => (JSON.parse(row.retained_artifacts) as string[]).length > 0,
    );
    return {
      root: target.root,
      receipt,
      ids,
      inside: new Set<string>(ids),
      scan: target.scanArtifactReferences !== false || retainedInReceipt,
      forks: [] as SessionDeletionSnapshot["forks"],
      references: new Map<string, SessionDeletionReference>(),
      foreignRuntime: false,
      localRuntimeIds: [] as SessionId[],
    };
  });
  type RootState = (typeof roots)[number];
  const owners = new Map<string, RootState[]>();
  for (const state of roots)
    for (const id of state.ids) owners.set(id, [...(owners.get(id) ?? []), state]);

  if (owners.size)
    for (const row of db
      .prepare(
        "select id as sessionId,title,parent_id from session where not exists(select 1 from session_purge where session_id=session.id) order by id",
      )
      .iterate() as Iterable<{ sessionId: SessionId; title: string; parent_id: string | null }>) {
      if (!row.parent_id) continue;
      for (const state of owners.get(row.parent_id) ?? [])
        if (!state.inside.has(row.sessionId))
          state.forks.push({ sessionId: row.sessionId, title: row.title });
    }

  const scanOwners = new Map<string, RootState[]>();
  for (const [id, states] of owners) {
    const scanning = states.filter((state) => state.scan);
    if (scanning.length) scanOwners.set(id, scanning);
  }
  if (scanOwners.size)
    for (const query of artifactReferenceQueries()) {
      const rows = db.prepare(query).iterate() as Iterable<{
        session_id: SessionId;
        body: string;
        title: string;
      }>;
      for (const row of rows) {
        for (const match of row.body.matchAll(/tcode-artifact:\/\/([^/"\\\s]+)\/([^"\\\s/?#]+)/g)) {
          let sessionId: SessionId;
          let artifactId: string;
          try {
            sessionId = decodeURIComponent(match[1]!) as SessionId;
            artifactId = decodeURIComponent(match[2]!);
          } catch {
            continue;
          }
          for (const state of scanOwners.get(sessionId) ?? []) {
            if (state.inside.has(row.session_id)) continue;
            const key = `${sessionId}/${artifactId}`;
            const entry = state.references.get(key) ?? { sessionId, artifactId, referrers: [] };
            if (!entry.referrers.some((ref) => ref.sessionId === row.session_id))
              entry.referrers.push({ sessionId: row.session_id, title: row.title });
            state.references.set(key, entry);
          }
        }
      }
    }
  for (const state of roots)
    for (const row of state.receipt)
      for (const artifactId of JSON.parse(row.retained_artifacts) as string[]) {
        const key = `${row.session_id}/${artifactId}`;
        if (!state.references.has(key))
          state.references.set(key, { sessionId: row.session_id, artifactId, referrers: [] });
      }

  if (owners.size)
    for (const row of db
      .prepare("select session_id,owner_id,process_id from session_runtime_presence")
      .all() as Array<{ session_id: string; owner_id: string; process_id: number }>) {
      const states = owners.get(row.session_id);
      if (!states) continue;
      if (row.owner_id === ownerId) {
        for (const state of states) state.localRuntimeIds.push(row.session_id as SessionId);
        continue;
      }
      let alive = true;
      try {
        process.kill(row.process_id, 0);
      } catch (error) {
        alive = (error as NodeJS.ErrnoException).code !== "ESRCH";
      }
      if (alive) for (const state of states) state.foreignRuntime = true;
      else
        db.prepare("delete from session_runtime_presence where session_id=? and owner_id=?").run(
          row.session_id,
          row.owner_id,
        );
    }

  const admittedInput = db.prepare(
    "select 1 from session_input where session_id=? and status='admitted' limit 1",
  );
  const activeTarget = db.prepare(
    "select 1 from session_target where session_id=? and status='active' limit 1",
  );
  const factQuery = db.prepare("select id,time_updated from session where id=?");
  const sessionWorkspace = db.prepare(
    "select directory as path,workspace_id as identity,owner_project_path as owner from session where id=?",
  );
  const purgeWorkspace = db.prepare(
    "select workspace_path as path,workspace_identity as identity,owner_project_path as owner from session_purge where session_id=?",
  );
  return roots.map((state) => {
    const { ids, receipt, forks } = state;
    const pendingWork =
      !receipt.length && ids.some((id) => Boolean(admittedInput.get(id) || activeTarget.get(id)));
    const orderedReferences = [...state.references.values()].sort((a, b) =>
      `${a.sessionId}/${a.artifactId}`.localeCompare(`${b.sessionId}/${b.artifactId}`),
    );
    for (const ref of orderedReferences)
      ref.referrers.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
    const facts = ids.map((id) => factQuery.get(id));
    const workspace = purgeWorkspace.get(state.root) ?? sessionWorkspace.get(state.root);
    const revision = createHash("sha256")
      .update(
        JSON.stringify({
          ids,
          facts,
          forks,
          references: orderedReferences,
          pendingWork,
          workspace,
        }),
      )
      .digest("hex");
    return {
      ownerProjectPath: (workspace?.owner ?? undefined) as string | undefined,
      workspacePath: workspace?.path as string | undefined,
      workspaceIdentity: (workspace?.identity ?? undefined) as string | undefined,
      revision,
      sessionIds: ids,
      forks,
      references: orderedReferences,
      foreignRuntime: state.foreignRuntime,
      localRuntimeIds: state.localRuntimeIds,
      pendingWork,
      deleting: receipt.some((row) => row.state === "deleting"),
      completed: receipt.length > 0 && receipt.every((row) => row.state === "deleted"),
    };
  });
}

export function beginSessionDeletion(
  db: DatabaseSync,
  root: SessionId,
  ownerId: string,
  revision: string,
  operationId: string,
  retained: Array<{ sessionId: SessionId; artifactId: string }>,
  options: { scanArtifactReferences?: boolean; verifiedProjectPath?: string } = {},
): void {
  db.exec("begin immediate");
  try {
    const snapshot = inspectSessionDeletion(db, root, ownerId, options);
    if (snapshot.foreignRuntime || snapshot.pendingWork)
      throw Object.assign(new Error("session-data.running"), { code: "running" });
    if (!snapshot.deleting && !snapshot.completed) {
      if (snapshot.revision !== revision || !snapshot.sessionIds.length)
        throw Object.assign(new Error("session-data.changed"), { code: "changed" });
      const insert = db.prepare(
        "insert into session_purge(session_id,root_id,operation_id,retained_artifacts,workspace_path,workspace_identity,owner_project_path,state) values(?,?,?,?,?,?,?,'deleting')",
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
          snapshot.ownerProjectPath ?? options.verifiedProjectPath ?? null,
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
