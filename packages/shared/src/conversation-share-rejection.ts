import { z } from "zod";

const rejectionCoordinateSchema = z
  .string()
  .min(1)
  .max(65)
  .regex(/^[A-Za-z0-9_.[\]~-]+$/u);
// artifact_id 的协议上限是 128；服务端清洗后可能再追加一个 `~`。不能沿用 65 的坐标上限，
// 否则长 ID 会被整段丢弃，客户端反查不到是哪个文件。
const rejectionArtifactIdSchema = z
  .string()
  .min(1)
  .max(129)
  .regex(/^[A-Za-z0-9_.[\]~-]+$/u);

/** 发布拒绝的结构化坐标；各字段独立降级，未知规则或新字段不会让整条信封解析失败。 */
export const conversationShareRejectionSchema = z.object({
  rule: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9_]*$/u),
  path: rejectionCoordinateSchema.optional().catch(undefined),
  field: rejectionCoordinateSchema.optional().catch(undefined),
  row_index: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().catch(undefined),
  row_kind: rejectionCoordinateSchema.optional().catch(undefined),
  /** 服务端拒绝涉及的产物（发布方自定的 artifact_id），客户端据此反查文件名与所属轮次。 */
  artifact_id: rejectionArtifactIdSchema.optional().catch(undefined),
  /** 公开投影轮次 ID；客户端据此换回本地轮次身份，不能直接当本地 ID 使用。 */
  product_turn_id: rejectionCoordinateSchema.optional().catch(undefined),
  /** 超限类规则的实际值与上限。 */
  actual: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().catch(undefined),
  limit: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().catch(undefined),
  /** 建议的下一步动作；未知值忽略，保持信封向前兼容。 */
  next_step: z
    .enum([
      "deselect_turn",
      "adjust_selection",
      "check_file",
      "confirm_disclosure",
      "update_client",
      "retry",
      "none",
    ])
    .optional()
    .catch(undefined),
  /** 原样重试是否可能成功；false 表示必须先调整选择或文件。 */
  retryable: z.boolean().optional().catch(undefined),
});
export type ConversationShareRejection = z.infer<typeof conversationShareRejectionSchema>;

export const conversationShareRequestIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._:-]{1,128}$/u);

/**
 * 错误信封对 code 不设枚举：后端上线一个新业务码时，老客户端应该照样能拿到服务端 msg，
 * 而不是整条信封解析失败、退化成没有上下文的 "HTTP 4xx"。
 */
export const conversationShareErrorEnvelopeSchema = z.object({
  code: z.number().int(),
  msg: z.string(),
  logid: conversationShareRequestIdSchema.optional().catch(undefined),
  data: conversationShareRejectionSchema.optional().catch(undefined),
});
export type ConversationShareErrorEnvelope = z.infer<typeof conversationShareErrorEnvelopeSchema>;
