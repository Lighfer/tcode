import type { DatabaseSync } from "node:sqlite";
import type { ForkCommitBundle, MessageWithParts, SessionId } from "@tcode/contracts";
import { decodeMessageRow, decodePartRow, partCreatedAt } from "../codecs.js";
import type { MessageRow, PartRow } from "../rows.js";
import { saveMessage, savePart } from "./messages.js";

const COPY_BATCH_SIZE = 128;
const JSON_EDIT_BATCH_SIZE = 128;

/** 正文留在 SQLite；仅将既有 fork 规则需要的元数据交给同步规划器。 */
export function forkSourceMetadata(db: DatabaseSync, sessionID: SessionId): MessageWithParts[] {
  const messages = db
    .prepare(`
    select id, session_id, json_remove(data, '$.summary.body', '$.summary.diffs', '$.system') as data
    from message where session_id = ?
    order by sequence is null, sequence, time_created, rowid
  `)
    .all(sessionID) as unknown as MessageRow[];
  // 旧版隐藏提醒的选型判定仍读文本，不能用截断前缀改变既有语义。
  const parts = db
    .prepare(`
    select p.id, p.message_id, p.session_id,
      case when json_type(p.data, '$.state.attachments') = 'array' then
        json_set(projected.data, '$.state.attachments', json((
          select json_group_array(json_remove(value, '$.url'))
          from json_each(p.data, '$.state.attachments')
        ))) else projected.data end as data
    from part p join (
      select p0.id, json_remove(case when json_extract(m0.data, '$.role') = 'user'
          and json_extract(m0.data, '$.semantics.kind') = 'system_reminder'
          and json_extract(m0.data, '$.semantics.uiVisibility') = 'hidden'
          then p0.data else json_remove(p0.data, '$.text') end,
        '$.url', '$.state.input', '$.state.output', '$.state.raw', '$.state.error',
        '$.prompt', '$.description', '$.files', '$.snapshot'
      ) as data from part p0 join message m0 on m0.id = p0.message_id and m0.session_id = p0.session_id where p0.session_id = ?
    ) projected on projected.id = p.id
    where p.session_id = ?
    order by p.message_id, p.sequence is null, p.sequence, p.time_created, p.id
  `)
    .all(sessionID, sessionID) as unknown as PartRow[];
  const partsByMessage = new Map<string, MessageWithParts["parts"]>();
  for (const row of parts) {
    const part = decodePartRow(row);
    const list = partsByMessage.get(row.message_id) ?? [];
    list.push(part);
    partsByMessage.set(row.message_id, list);
  }
  return messages.map((row) => ({
    info: decodeMessageRow(row),
    parts: partsByMessage.get(row.id) ?? [],
  }));
}

type JsonObject = Record<string, unknown>;
interface Changes {
  remove: string[];
  set: string[];
  values: unknown[];
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 比较同一份轻量投影的克隆前后值，只改引用/可见性等真实差异。不能用 merge-patch：
// 它会删除显式 null，也不能用全量 JSON 覆盖：那会丢失未读出的正文与旧版快照字段。
function diffJson(before: unknown, after: unknown, path: string, changes: Changes): void {
  if (before === after) return;
  if (isObject(before) && isObject(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      diffJson(before[key], after[key], `${path}.${JSON.stringify(key)}`, changes);
    }
  } else if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
    // orderedMessageIds 可包含整个长对话。标量数组整体改写，避免每个 ID 占一个
    // JSON 函数参数；附件对象仍逐字段改写，保留投影时省略的 URL/正文。
    if (after.every((value) => value === null || typeof value !== "object")) {
      if (after.some((value, index) => value !== before[index])) {
        changes.set.push(path);
        changes.values.push(after);
      }
      return;
    }
    before.forEach((value, index) => diffJson(value, after[index], `${path}[${index}]`, changes));
  } else if (after === undefined) {
    changes.remove.push(path);
  } else {
    changes.set.push(path);
    changes.values.push(after);
  }
}

interface CopyRow {
  source: string;
  id: string;
  messageId?: string;
  created: number;
  updated: number;
  sequence: number;
  values: unknown[];
}
interface CopyGroup {
  changes: Changes;
  rows: CopyRow[];
}

function addCopy(
  groups: Map<string, CopyGroup>,
  before: object,
  after: object,
  row: Omit<CopyRow, "values">,
): void {
  const changes: Changes = { remove: [], set: [], values: [] };
  const dataOnly = (value: object) => {
    const { id: _id, sessionID: _sessionID, messageID: _messageID, ...data } = value as JsonObject;
    return data;
  };
  diffJson(dataOnly(before), dataOnly(after), "$", changes);
  const key = JSON.stringify([changes.remove, changes.set]);
  const group = groups.get(key) ?? { changes, rows: [] };
  group.rows.push({ ...row, values: changes.values });
  groups.set(key, group);
}

function insertCopies(
  db: DatabaseSync,
  table: "message" | "part",
  groups: Map<string, CopyGroup>,
  parent: SessionId,
  child: SessionId,
): void {
  for (const { changes, rows } of groups.values()) {
    let data = "source.data";
    for (let offset = 0; offset < changes.remove.length; offset += JSON_EDIT_BATCH_SIZE) {
      data = `json_remove(${data}, ${changes.remove
        .slice(offset, offset + JSON_EDIT_BATCH_SIZE)
        .map(() => "?")
        .join(",")})`;
    }
    for (let offset = 0; offset < changes.set.length; offset += JSON_EDIT_BATCH_SIZE) {
      data = `json_set(${data}, ${changes.set
        .slice(offset, offset + JSON_EDIT_BATCH_SIZE)
        .map((_, index) => `?, json(plan.value -> '$.values[${offset + index}]')`)
        .join(",")})`;
    }
    // 普通 JOIN 会被 SQLite 排成 source 在外层，每批重复扫描整个父会话，退化为平方级。
    // CROSS JOIN 固定 plan 在外层，每个复制项只按源记录主键查询一次。
    const statement = db.prepare(`
      insert into ${table} (id, session_id, ${table === "part" ? "message_id," : ""} time_created, time_updated, sequence, data)
      select json_extract(plan.value, '$.id'), ?, ${table === "part" ? "json_extract(plan.value, '$.messageId')," : ""}
        json_extract(plan.value, '$.created'), json_extract(plan.value, '$.updated'), json_extract(plan.value, '$.sequence'), ${data}
      from json_each(?) plan cross join ${table} source on source.id = json_extract(plan.value, '$.source')
      where source.session_id = ?
    `);
    for (let index = 0; index < rows.length; index += COPY_BATCH_SIZE) {
      const batch = rows.slice(index, index + COPY_BATCH_SIZE);
      const result = statement.run(
        child,
        ...changes.remove,
        ...changes.set,
        JSON.stringify(batch),
        parent,
      );
      if (Number(result.changes) !== batch.length) throw new Error("Fork copy source missing");
    }
  }
}

/** 调用方持有 BEGIN IMMEDIATE；严格 INSERT 防止 ID 冲突把其他会话记录改绑到 child。 */
export function copyForkMessages(
  db: DatabaseSync,
  bundle: ForkCommitBundle,
  source: MessageWithParts[],
): void {
  const sources = new Map(source.map((message) => [String(message.info.id), message]));
  const messageGroups = new Map<string, CopyGroup>();
  const partGroups = new Map<string, CopyGroup>();
  const fresh: { message: MessageWithParts; sequence: number }[] = [];
  const now = Date.now();
  bundle.messages.forEach((message, sequence) => {
    const sourceId = bundle.copySources?.messages[message.info.id];
    if (!sourceId) {
      fresh.push({ message, sequence });
      return;
    }
    const original = sources.get(sourceId);
    if (!original) throw new Error("Fork message copy source is not parent-local");
    addCopy(messageGroups, original.info, message.info, {
      source: sourceId,
      id: message.info.id,
      sequence,
      created: message.info.time.created,
      updated:
        message.info.role === "assistant"
          ? (message.info.time.completed ?? now)
          : message.info.time.created,
    });
    const originalParts = new Map(original.parts.map((part) => [String(part.id), part]));
    message.parts.forEach((part, partSequence) => {
      const partSourceId = bundle.copySources?.parts[part.id];
      const originalPart = partSourceId && originalParts.get(partSourceId);
      if (!originalPart) throw new Error("Fork part copy source is not message-local");
      addCopy(partGroups, originalPart, part, {
        source: partSourceId,
        id: part.id,
        messageId: part.messageID,
        sequence: partSequence,
        created: partCreatedAt(part, now),
        updated: now,
      });
    });
  });
  insertCopies(db, "message", messageGroups, bundle.child.parentID!, bundle.child.id);
  insertCopies(db, "part", partGroups, bundle.child.parentID!, bundle.child.id);
  for (const { message, sequence } of fresh) {
    // 新建的边界提示没有复制源；显式保留 bundle 顺序，不依赖分组 INSERT 的执行顺序。
    if (db.prepare("select 1 from message where id = ?").get(message.info.id)) {
      throw new Error("Fork new message ID already exists");
    }
    saveMessage(db, message.info);
    db.prepare("update message set sequence = ? where id = ?").run(sequence, message.info.id);
    for (const part of message.parts) {
      if (db.prepare("select 1 from part where id = ?").get(part.id)) {
        throw new Error("Fork new part ID already exists");
      }
      savePart(db, part);
    }
  }
}
