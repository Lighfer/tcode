import type { MessagePayload } from "../api/types.js";
import type { MessageKey } from "../i18n/zh.js";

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
  | { readonly ok: false; readonly issue: MessageKey }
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

/** 未提交的草稿只属于本页；同一草稿重试复用请求和原有效期，服务端决定实际投递事实。 */
export function prepareMessage(
  draft: MessageDraft,
  knownClientIds: readonly string[],
  now: number,
  previous: MessageAttempt | null,
): PreparedMessage {
  const title = draft.title.trim();
  if (!title || title.length > 120 || /[\p{Cc}]/u.test(title))
    return { ok: false, issue: "messages.issue.title" };
  if (!draft.body.trim() || draft.body.length > 4000 || /[\p{Cc}&&[^\n\r\t]]/v.test(draft.body))
    return { ok: false, issue: "messages.issue.body" };
  if (
    !Number.isSafeInteger(draft.lifetimeHours) ||
    draft.lifetimeHours <= 0 ||
    draft.lifetimeHours > 720
  )
    return { ok: false, issue: "messages.issue.lifetime" };
  const selectedIds = [...new Set(draft.selectedIds)].sort();
  const knownIds = new Set(knownClientIds);
  if (draft.scope !== "selected" && draft.scope !== "all")
    return { ok: false, issue: "messages.issue.recipients" };
  const recipientCount = draft.scope === "all" ? knownIds.size : selectedIds.length;
  if (
    !recipientCount ||
    (draft.scope === "selected" && selectedIds.some((id) => !knownIds.has(id)))
  )
    return { ok: false, issue: "messages.issue.recipients" };
  const target: MessagePayload["target"] =
    draft.scope === "all" ? { kind: "all" } : { kind: "clients", clientIds: selectedIds };
  const signature = JSON.stringify({
    title,
    body: draft.body,
    target,
    lifetimeHours: draft.lifetimeHours,
  });
  const attempt =
    previous?.signature === signature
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
