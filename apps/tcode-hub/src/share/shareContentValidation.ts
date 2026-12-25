import {
  conversationShareContentBlockSchema,
  SHARE_CONTENT_LIMITS,
} from "@tcode/shared/conversation-share-content";
import { shareErrors } from "./shareErrors.js";
import type { ArtifactDescriptor } from "./shareWire.js";

/**
 * Hub 只接收本次分享中有明确落点的公开快照。
 * 校验不返回转换后的对象，持久化与摘要始终使用请求中的原始 JSON。
 */
export function validateShareContentBlocks(
  blocks: unknown[] | undefined,
  rows: readonly unknown[],
  artifacts: readonly ArtifactDescriptor[],
): void {
  if (blocks === undefined) return;
  if (blocks.length > SHARE_CONTENT_LIMITS.blocks) {
    throw shareErrors.limitExceeded("分享快照数量超过上限", {
      rule: "content_blocks_limit",
      field: "projection.content_blocks",
      actual: blocks.length,
      limit: SHARE_CONTENT_LIMITS.blocks,
      next_step: "adjust_selection",
      retryable: false,
    });
  }
  const rowById = new Map(
    rows.flatMap((row) => {
      if (!row || typeof row !== "object" || !("rowId" in row)) return [];
      const value = row as { rowId: unknown; kind?: unknown; productTurnId?: unknown };
      return typeof value.rowId === "number" ? [[value.rowId, value] as const] : [];
    }),
  );
  const artifactById = new Map(artifacts.map((artifact) => [artifact.artifact_id, artifact]));
  const ids = new Set<string>();
  for (const raw of blocks) {
    const parsed = conversationShareContentBlockSchema.safeParse(raw);
    if (!parsed.success) {
      throw shareErrors.invalidRequest("分享快照结构或版本无效", {
        rule: "field_invalid",
        field: "projection.content_blocks",
        row_index: blocks.indexOf(raw),
        next_step: "none",
        retryable: false,
      });
    }
    const block = parsed.data;
    const fallback = rowById.get(block.fallback_row_id);
    const expectedKind = block.type === "workflow" ? "assistantText" : "toolCall";
    if (
      ids.has(block.id) ||
      fallback?.kind !== expectedKind ||
      fallback.productTurnId !== block.product_turn_id
    ) {
      throw shareErrors.invalidRequest("分享快照标识重复或正文落点无效", {
        rule: ids.has(block.id) ? "duplicate" : "field_invalid",
        field: "projection.content_blocks",
        next_step: "none",
        retryable: false,
      });
    }
    ids.add(block.id);
    // 文件和图片必须来自同一分享、同一轮次的已上传附件，不能引用其它分享的资源。
    const resources = new Set(block.resource_ids);
    const used = new Set(
      block.type === "workflow"
        ? block.payload.artifacts.flatMap((artifact) =>
            "resource_id" in artifact && artifact.resource_id ? [artifact.resource_id] : [],
          )
        : (block.payload.images?.map((image) => image.resource_id) ?? []),
    );
    if (
      resources.size !== block.resource_ids.length ||
      resources.size !== used.size ||
      [...used].some((id) => !resources.has(id)) ||
      block.resource_ids.some(
        (id) => artifactById.get(id)?.producer_product_turn_id !== block.product_turn_id,
      )
    ) {
      throw shareErrors.uploadIncomplete("分享快照引用的附件不完整或轮次不一致", {
        rule: "artifact_manifest",
        field: "projection.content_blocks",
        product_turn_id: block.product_turn_id,
        next_step: "check_file",
        retryable: false,
      });
    }
  }
}
