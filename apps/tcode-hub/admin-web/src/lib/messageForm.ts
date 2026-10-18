import type { MessagePayload } from "../api/types.js";

/** 草稿校验未通过的字段，界面据此在对应输入旁显示原因。 */
export type MessageIssue = "title" | "body" | "lifetime" | "recipients";

export const MESSAGE_ISSUE_TEXT: Readonly<Record<MessageIssue, string>> = {
  title: "请填写 1 至 120 个字符的单行标题",
  body: "请填写 1 至 4000 个字符的纯文本正文",
  lifetime: "请选择不超过 30 天的有效期",
  recipients: "请选择至少一台仍在登记列表中的终端",
};

export interface MessageDraft {
  readonly title: string;
  readonly body: string;
  readonly scope: "selected" | "all";
  readonly selectedIds: readonly string[];
  readonly lifetimeHours: number;
}

export interface MessageAttempt {
  readonly signature: string;
  readonly command: MessagePayload;
  readonly recipientCount: number;
}

export type PreparedMessage =
  | { readonly ok: false; readonly issue: MessageIssue }
  | { readonly ok: true; readonly attempt: MessageAttempt; readonly recipientCount: number };

/** 内网 HTTP 页面没有 randomUUID 时仍可使用 getRandomValues，不依赖弱随机或时间戳生成发布身份。 */
export function newMessageRequestId(
  random: Pick<Crypto, "getRandomValues"> = globalThis.crypto,
): string {
  const bytes = random.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 去重并去掉已不在登记列表的终端，按固定顺序返回；已选数量与发送目标都以它为准。 */
export function registeredRecipients(
  selectedIds: readonly string[],
  knownClientIds: readonly string[],
): string[] {
  const known = new Set(knownClientIds);
  return [...new Set(selectedIds)].filter((id) => known.has(id)).sort();
}

/**
 * 未提交的草稿只属于本页；同一草稿重试复用请求和原有效期（Hub 对同一请求只接受相同内容），服务端决定实际投递事实。
 * 原有效期已经过去时，Hub 会拒绝这个请求，原样重试永远不会成功，因此改为生成新的请求；
 * 旧请求即使已被 Hub 保存，它的消息也已过期，不会造成重复投递。
 */
export function prepareMessage(
  draft: MessageDraft,
  knownClientIds: readonly string[],
  now: number,
  previous: MessageAttempt | null,
): PreparedMessage {
  const title = draft.title.trim();
  if (!title || title.length > 120 || /[\p{Cc}]/u.test(title)) return { ok: false, issue: "title" };
  if (!draft.body.trim() || draft.body.length > 4000 || /[\p{Cc}&&[^\n\r\t]]/v.test(draft.body))
    return { ok: false, issue: "body" };
  if (
    !Number.isSafeInteger(draft.lifetimeHours) ||
    draft.lifetimeHours <= 0 ||
    draft.lifetimeHours > 720
  )
    return { ok: false, issue: "lifetime" };
  if (draft.scope !== "selected" && draft.scope !== "all")
    return { ok: false, issue: "recipients" };
  const selectedIds = registeredRecipients(draft.selectedIds, knownClientIds);
  const recipientCount = draft.scope === "all" ? new Set(knownClientIds).size : selectedIds.length;
  if (!recipientCount) return { ok: false, issue: "recipients" };
  const target: MessagePayload["target"] =
    draft.scope === "all" ? { kind: "all" } : { kind: "clients", clientIds: selectedIds };
  const signature = JSON.stringify({
    title,
    body: draft.body,
    target,
    lifetimeHours: draft.lifetimeHours,
  });
  const reusable =
    previous !== null && previous.signature === signature && previous.command.expiresAt > now;
  const attempt = reusable
    ? previous
    : {
        signature,
        recipientCount,
        command: {
          requestId: newMessageRequestId(),
          title,
          body: draft.body,
          target,
          expiresAt: now + draft.lifetimeHours * 3600000,
        },
      };
  return { ok: true, attempt, recipientCount: attempt.recipientCount };
}
