import { randomUUID } from "node:crypto";
import type { HubDatabase } from "./database.js";
import type { TerminalStore } from "./terminals.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const MAX_MESSAGE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RECIPIENTS_PER_REQUEST = 10_000;

export type HubMessageTarget =
  | { readonly kind: "all" }
  | { readonly kind: "clients"; readonly clientIds: readonly string[] };

export interface PublishHubMessageInput {
  readonly requestId: string;
  readonly title: string;
  readonly body: string;
  readonly target: HubMessageTarget;
  readonly expiresAt: number;
}

export interface HubMessage {
  readonly id: string;
  readonly sequence: number;
  readonly title: string;
  readonly body: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface HubMessageView extends HubMessage {
  readonly target: HubMessageTarget;
  readonly recipientCount: number;
  readonly acknowledgedCount: number;
}

interface MessageRow {
  sequence: number;
  id: string;
  request_id: string;
  title: string;
  body: string;
  target_json: string;
  created_at: number;
  expires_at: number;
  recipient_count: number;
  acknowledged_count: number;
}

export class HubMessageInputError extends Error {}
export class HubMessageConflictError extends Error {
  constructor() {
    super("同一发布请求的内容不同，请重新发送");
  }
}

function normalizeTarget(target: HubMessageTarget): HubMessageTarget {
  if (target?.kind === "all") return { kind: "all" };
  if (
    target?.kind !== "clients" ||
    !Array.isArray(target.clientIds) ||
    !target.clientIds.length ||
    target.clientIds.length > MAX_RECIPIENTS_PER_REQUEST ||
    target.clientIds.some((id) => typeof id !== "string" || !UUID_PATTERN.test(id))
  ) {
    throw new HubMessageInputError("收件人必须是全部终端或有效的终端列表");
  }
  return { kind: "clients", clientIds: [...new Set(target.clientIds)].sort() };
}

function normalizeInput(input: PublishHubMessageInput): PublishHubMessageInput {
  if (typeof input?.requestId !== "string" || !UUID_PATTERN.test(input.requestId)) {
    throw new HubMessageInputError("发布请求 ID 格式不正确");
  }
  if (
    typeof input.title !== "string" ||
    !input.title.trim() ||
    input.title.trim().length > 120 ||
    /[\p{Cc}]/u.test(input.title)
  ) {
    throw new HubMessageInputError("消息标题应为 1 至 120 个字符的单行文本");
  }
  if (
    typeof input.body !== "string" ||
    !input.body.trim() ||
    input.body.length > 4000 ||
    /[\p{Cc}&&[^\n\r\t]]/v.test(input.body)
  ) {
    throw new HubMessageInputError("消息正文应为 1 至 4000 个字符的纯文本");
  }
  if (!Number.isSafeInteger(input.expiresAt) || input.expiresAt <= 0) {
    throw new HubMessageInputError("消息有效期格式不正确");
  }
  return { ...input, title: input.title.trim(), target: normalizeTarget(input.target) };
}

function toMessage(row: MessageRow): HubMessage {
  return {
    id: row.id,
    sequence: row.sequence,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function toView(row: MessageRow): HubMessageView {
  return {
    ...toMessage(row),
    target: JSON.parse(row.target_json) as HubMessageTarget,
    recipientCount: row.recipient_count,
    acknowledgedCount: row.acknowledged_count,
  };
}

const SELECT_MESSAGES = `SELECT m.*,
  (SELECT COUNT(*) FROM hub_message_recipients WHERE message_id = m.id) AS recipient_count,
  (SELECT COUNT(*) FROM hub_message_recipients WHERE message_id = m.id AND acknowledged_at IS NOT NULL) AS acknowledged_count
  FROM hub_messages m`;

export function validateMessageAcknowledgements(
  value: unknown,
): asserts value is readonly string[] {
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    value.some((id) => typeof id !== "string" || !UUID_PATTERN.test(id))
  ) {
    throw new HubMessageInputError("消息确认列表格式不正确");
  }
}

/** 发布与收件人写入是一个事务；重试同一请求不会重新广播，确认只更新自己的投递记录。 */
export class HubMessageStore {
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly db: HubDatabase,
    private readonly terminals: TerminalStore,
  ) {}

  publish(input: PublishHubMessageInput, now = Date.now()): HubMessageView {
    const normalized = normalizeInput(input);
    const targetJson = JSON.stringify(normalized.target);
    const current = this.db
      .prepare(`${SELECT_MESSAGES} WHERE m.request_id = ?`)
      .get(normalized.requestId) as MessageRow | undefined;
    if (current) {
      if (
        current.title !== normalized.title ||
        current.body !== normalized.body ||
        current.expires_at !== normalized.expiresAt ||
        current.target_json !== targetJson
      ) {
        throw new HubMessageConflictError();
      }
      return toView(current);
    }
    if (normalized.expiresAt <= now || normalized.expiresAt - now > MAX_MESSAGE_LIFETIME_MS) {
      throw new HubMessageInputError("消息有效期应在当前时间之后且不超过 30 天");
    }
    const allClientIds = this.terminals.ids();
    const clientIds = normalized.target.kind === "all" ? allClientIds : normalized.target.clientIds;
    if (!clientIds.length) throw new HubMessageInputError("没有可接收消息的收件人");
    const knownIds = new Set(allClientIds);
    if (clientIds.some((id) => !knownIds.has(id))) {
      throw new HubMessageInputError("所选终端不存在");
    }
    const id = randomUUID();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `INSERT INTO hub_messages (id, request_id, title, body, target_json, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          normalized.requestId,
          normalized.title,
          normalized.body,
          targetJson,
          now,
          normalized.expiresAt,
        );
      const insertRecipient = this.db.prepare(
        "INSERT INTO hub_message_recipients (message_id, client_id) VALUES (?, ?)",
      );
      for (const clientId of clientIds) insertRecipient.run(id, clientId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    const result = toView(
      this.db.prepare(`${SELECT_MESSAGES} WHERE m.id = ?`).get(id) as unknown as MessageRow,
    );
    for (const listener of this.listeners) {
      // 已提交的消息不能因观察者抛错变成发布失败，否则管理端重试会误判结果。
      try {
        listener();
      } catch {
        /* 观察者不参与事务。 */
      }
    }
    return result;
  }

  pending(clientId: string, now = Date.now()): HubMessage[] {
    const rows = this.db
      .prepare(
        `SELECT m.* FROM hub_messages m JOIN hub_message_recipients r ON r.message_id = m.id
       WHERE r.client_id = ? AND r.acknowledged_at IS NULL AND m.expires_at > ?
       ORDER BY m.sequence LIMIT 100`,
      )
      .all(clientId, now) as unknown as MessageRow[];
    return rows.map(toMessage);
  }

  acknowledge(clientId: string, messageIds: readonly string[], now = Date.now()): number {
    validateMessageAcknowledgements(messageIds);
    let count = 0;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const update = this.db.prepare(
        `UPDATE hub_message_recipients SET acknowledged_at = ?
         WHERE client_id = ? AND message_id = ? AND acknowledged_at IS NULL`,
      );
      for (const id of new Set(messageIds)) count += Number(update.run(now, clientId, id).changes);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return count;
  }

  list(): HubMessageView[] {
    return (
      this.db
        .prepare(`${SELECT_MESSAGES} ORDER BY m.sequence DESC LIMIT 200`)
        .all() as unknown as MessageRow[]
    ).map(toView);
  }

  onDidPublish(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
