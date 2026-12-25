import { CONVERSATION_SHARE_CONTENT_VERSIONS } from "@tcode/shared/conversation-share-content";
import { z } from "zod";
import type { ShareLimits } from "../config.js";
import { shareErrors } from "./shareErrors.js";

/** Hub 产出与理解的分享载荷版本，与客户端 CONVERSATION_SHARE_SCHEMA_VERSION 对应。 */
export const SHARE_SCHEMA_VERSION = 1;

export const ACCESS_MODES = ["private", "public_readonly", "public_importable"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

const ARTIFACT_TYPES = ["pdf", "pptx", "docx", "xlsx", "image", "html", "md", "text"] as const;
type ArtifactType = (typeof ARTIFACT_TYPES)[number];

interface AllowedArtifact {
  type: ArtifactType;
  extensions: string[];
  mime_types: string[];
}

const OOXML_PREFIX = "application/vnd.openxmlformats-officedocument";

/**
 * 允许发布的附件类型。扩展名与 MIME 的匹配规则与客户端一致（各自在列表内即可），
 * 不含 SVG：附件从 Hub 同源下发，SVG 内嵌脚本会在直接打开时执行。
 */
const ALLOWED_ARTIFACTS: readonly AllowedArtifact[] = [
  { type: "pdf", extensions: ["pdf"], mime_types: ["application/pdf"] },
  {
    type: "pptx",
    extensions: ["pptx"],
    mime_types: [`${OOXML_PREFIX}.presentationml.presentation`],
  },
  { type: "docx", extensions: ["docx"], mime_types: [`${OOXML_PREFIX}.wordprocessingml.document`] },
  { type: "xlsx", extensions: ["xlsx"], mime_types: [`${OOXML_PREFIX}.spreadsheetml.sheet`] },
  { type: "html", extensions: ["html", "htm"], mime_types: ["text/html"] },
  { type: "md", extensions: ["md"], mime_types: ["text/markdown"] },
  { type: "text", extensions: ["txt"], mime_types: ["text/plain"] },
  {
    type: "image",
    extensions: ["png", "jpg", "jpeg", "gif", "webp"],
    mime_types: ["image/png", "image/jpeg", "image/gif", "image/webp"],
  },
];

export function isArtifactAllowed(type: string, extension: string, mimeType: string): boolean {
  const allowed = ALLOWED_ARTIFACTS.find((candidate) => candidate.type === type);
  return (
    allowed !== undefined &&
    allowed.extensions.includes(extension.toLowerCase()) &&
    allowed.mime_types.includes(mimeType.toLowerCase())
  );
}

export function buildCapabilities(limits: ShareLimits) {
  return {
    ttl_ms: limits.ttlMs,
    min_ttl_ms: limits.minTtlMs,
    max_ttl_ms: limits.maxTtlMs,
    max_rows: limits.maxRows,
    max_payload_bytes: limits.maxPayloadBytes,
    max_artifact_count: limits.maxArtifactCount,
    max_artifact_bytes: limits.maxArtifactBytes,
    max_total_artifact_bytes: limits.maxTotalArtifactBytes,
    schema_version: SHARE_SCHEMA_VERSION,
    content_block_versions: CONVERSATION_SHARE_CONTENT_VERSIONS,
    access_modes: [...ACCESS_MODES],
    allowed_artifacts: ALLOWED_ARTIFACTS,
  };
}

/** 校验用户选择的分享有效期必须落在服务端允许范围内，越界统一返回 400 / 3203。 */
export function assertTtlWithinBounds(ttlMs: number | undefined, limits: ShareLimits): void {
  if (ttlMs === undefined) return;
  if (ttlMs < limits.minTtlMs || ttlMs > limits.maxTtlMs) {
    throw shareErrors.invalidRequest(
      `ttl_ms 必须在 ${limits.minTtlMs} 到 ${limits.maxTtlMs} 毫秒之间，当前值: ${ttlMs}`,
      {
        rule: "invalid_ttl",
        field: "ttl_ms",
        actual: ttlMs,
        limit: ttlMs < limits.minTtlMs ? limits.minTtlMs : limits.maxTtlMs,
        next_step: "adjust_selection",
        retryable: false,
      },
    );
  }
}

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const nonEmptyText = z.string().trim().min(1);

export const preparationRequestSchema = z.object({
  client_request_id: nonEmptyText,
  title: nonEmptyText,
  schema_version: z.number().int().positive(),
  access_mode: z.enum(ACCESS_MODES),
  payload_sha256: sha256Schema,
  artifact_count: z.number().int().nonnegative(),
  ttl_ms: z.number().int().positive().optional(),
  source_session_id: z.string().trim().min(1).max(128).optional(),
});

export const managedUpdateRequestSchema = z
  .object({
    access_mode: z.enum(ACCESS_MODES).optional(),
    ttl_ms: z.number().int().positive().optional(),
  })
  .strict()
  .refine((value) => value.access_mode !== undefined || value.ttl_ms !== undefined, {
    message: "至少需要提供 access_mode 或 ttl_ms",
  });

/** 宽松对象：未知字段原样保留并回显，客户端导入时按原始值复核摘要。 */
export const artifactDescriptorSchema = z.looseObject({
  artifact_id: nonEmptyText,
  logical_artifact_key: nonEmptyText,
  producer_product_turn_id: nonEmptyText,
  artifact_version: z.number().int().positive(),
  state: z.literal("current"),
  ref: z.string().regex(/^tcode-artifact:\/\/share\/[A-Za-z0-9._~-]+$/u),
  artifact_type: z.enum(ARTIFACT_TYPES),
  display_name: nonEmptyText,
  original_path: z.string().min(1).optional(),
  extension: nonEmptyText,
  mime_type: nonEmptyText,
  size_bytes: z.number().int().nonnegative(),
  sha256: sha256Schema,
});
export type ArtifactDescriptor = z.infer<typeof artifactDescriptorSchema>;

export const disclosureSchema = z.looseObject({
  version: z.literal(1),
  accepted_at: z.number().int().positive(),
  acknowledged_no_secret_detection: z.literal(true),
});

export const confirmRequestSchema = z.looseObject({
  selected_product_turn_ids: z.array(nonEmptyText).min(1),
  projection: z.looseObject({
    rows: z.array(z.looseObject({ kind: nonEmptyText })).min(1),
    content_blocks: z.array(z.unknown()).max(200).optional(),
  }),
  integrity: z.looseObject({
    projection_sha256: sha256Schema,
    content_blocks_sha256: sha256Schema.optional(),
    artifact_set_sha256: sha256Schema,
  }),
});

export const continuationRequestSchema = z.object({
  schema_version: z.number().int().positive(),
  client_request_id: nonEmptyText,
});
