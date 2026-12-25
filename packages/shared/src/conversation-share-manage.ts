import { z } from "zod";

export const conversationShareAccessModeSchema = z.enum([
  "private",
  "public_readonly",
  "public_importable",
]);
export type ConversationShareAccessMode = z.infer<typeof conversationShareAccessModeSchema>;

/**
 * 分享有效期选项：默认值与可选范围都来自执行发布的同一份 capabilities。
 * 服务端未声明范围时返回 undefined，调用方不显示选择也不发送 ttl_ms。
 */
export interface ConversationShareTtlOptions {
  defaultMs: number;
  minMs: number;
  maxMs: number;
}

export function resolveConversationShareTtlOptions(capabilities: {
  readonly ttl_ms: number;
  readonly min_ttl_ms?: number;
  readonly max_ttl_ms?: number;
}): ConversationShareTtlOptions | undefined {
  const { ttl_ms: defaultMs, min_ttl_ms: minMs, max_ttl_ms: maxMs } = capabilities;
  if (minMs === undefined || maxMs === undefined || minMs > maxMs) return undefined;
  if (defaultMs < minMs || defaultMs > maxMs) return undefined;
  return { defaultMs, minMs, maxMs };
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** 发布与管理页共用的有效期预设；只展示落在服务端范围内的值，并并入服务端默认值。 */
export const CONVERSATION_SHARE_TTL_PRESETS_MS: readonly number[] = [
  HOUR_MS,
  DAY_MS,
  7 * DAY_MS,
  30 * DAY_MS,
];

export function conversationShareTtlChoices(options: ConversationShareTtlOptions): number[] {
  const choices = new Set(
    CONVERSATION_SHARE_TTL_PRESETS_MS.filter(
      (value) => value >= options.minMs && value <= options.maxMs,
    ),
  );
  choices.add(options.defaultMs);
  return [...choices].sort((left, right) => left - right);
}

/** 管理列表每页条数；与服务端默认值一致，显式传入避免依赖服务端默认。Web 与桌面共用。 */
export const CONVERSATION_SHARE_MANAGE_PAGE_SIZE = 20;

/** 管理 API 的状态只会是 active/revoked；其它取值视为契约错误。 */
export const conversationShareManagedStatusSchema = z.enum(["active", "revoked"]);
export type ConversationShareManagedStatus = z.infer<typeof conversationShareManagedStatusSchema>;

export const conversationShareManagedItemSchema = z.object({
  share_id: z.string().trim().min(1),
  share_code: z.string().trim().min(1),
  share_url: z.string().url(),
  title: z.string(),
  access_mode: conversationShareAccessModeSchema,
  status: conversationShareManagedStatusSchema,
  created_at: z.number().int().nonnegative(),
  expires_at: z.number().int().nonnegative(),
  /** 发布时上传的来源会话 ID；旧服务端或旧分享没有该字段，禁止返回 null。 */
  source_session_id: z.string().min(1).optional(),
  /**
   * 已签发的附件下载地址最长还能用多少秒（服务端取 min(签名时长, 分享剩余有效期)，向上取整）。
   * 撤销或删除确认据此告知访问者最长还能下载多久；0 表示没有仍有效的附件地址。
   */
  artifact_url_max_ttl_seconds: z.number().int().nonnegative().optional(),
});
export type ConversationShareManagedItem = z.infer<typeof conversationShareManagedItemSchema>;

/**
 * 撤销/删除确认文案里「访问者最长还能下载附件多少分钟」，向上取整。
 * 返回 undefined 表示旧服务端未下发该字段。
 */
export function conversationShareArtifactUrlMaxMinutes(
  item: Pick<ConversationShareManagedItem, "artifact_url_max_ttl_seconds">,
): number | undefined {
  const seconds = item.artifact_url_max_ttl_seconds;
  return seconds === undefined ? undefined : Math.ceil(seconds / 60);
}

export const conversationShareManagedListSchema = z.object({
  items: z.array(conversationShareManagedItemSchema),
  next_cursor: z.string().min(1).optional(),
});
export type ConversationShareManagedList = z.infer<typeof conversationShareManagedListSchema>;

// 出站请求保持 strict；至少带一个字段由调用方保证。
export const conversationShareManagedUpdateRequestSchema = z
  .object({
    access_mode: conversationShareAccessModeSchema.optional(),
    ttl_ms: z.number().int().positive().optional(),
  })
  .strict();
export type ConversationShareManagedUpdateRequest = z.infer<
  typeof conversationShareManagedUpdateRequestSchema
>;
