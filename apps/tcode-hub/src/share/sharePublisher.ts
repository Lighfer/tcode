import { validateShareContentBlocks } from "./shareContentValidation.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ShareRecord } from "../store/shares.js";
import { sha256CanonicalJson } from "./canonicalJson.js";
import { parseRequest, shareRecordData, type ShareDeps } from "./shareDeps.js";
import { shareErrors } from "./shareErrors.js";
import { discardShare } from "./shareLifecycle.js";
import {
  artifactDescriptorSchema,
  assertTtlWithinBounds,
  buildCapabilities,
  confirmRequestSchema,
  disclosureSchema,
  isArtifactAllowed,
  preparationRequestSchema,
  SHARE_SCHEMA_VERSION,
  type ArtifactDescriptor,
} from "./shareWire.js";

/** 准备阶段的确认期限，超时未确认的准备与其附件会被清理。 */
const PREPARATION_TTL_MS = 24 * 60 * 60 * 1000;

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 发布链路：能力发现 → 幂等准备 → 逐个上传附件 → 校验摘要并确认。 */
export class SharePublisher {
  constructor(private readonly deps: ShareDeps) {}

  capabilities(): ReturnType<typeof buildCapabilities> {
    return buildCapabilities(this.deps.limits);
  }

  /**
   * 创建发布准备。`publisherIp` 是路由层从连接地址得到的已规范化 IP（取不到时为 null），
   * 只在新建记录时写入；幂等重放沿用首次记录的值。
   */
  async createPreparation(
    ownerId: string,
    body: unknown,
    origin: string,
    publisherIp: string | null,
  ) {
    const { limits, store } = this.deps;
    const request = parseRequest(preparationRequestSchema, body, "发布准备请求");
    if (request.schema_version > SHARE_SCHEMA_VERSION) {
      throw shareErrors.invalidRequest("schema_version 高于 Hub 支持的版本", {
        rule: "unsupported_schema_version",
        field: "schema_version",
        actual: request.schema_version,
        limit: SHARE_SCHEMA_VERSION,
        next_step: "update_client",
        retryable: false,
      });
    }
    if (request.artifact_count > limits.maxArtifactCount) {
      throw shareErrors.limitExceeded(`附件数量超过上限 ${limits.maxArtifactCount}`, {
        rule: "artifact_count_limit",
        field: "artifact_count",
        actual: request.artifact_count,
        limit: limits.maxArtifactCount,
        next_step: "adjust_selection",
        retryable: false,
      });
    }
    assertTtlWithinBounds(request.ttl_ms, limits);

    const now = this.deps.now();
    const existing = store.findByOwnerRequest(ownerId, request.client_request_id);
    if (existing && existing.expiresAt > now) {
      const replayed =
        existing.title === request.title &&
        existing.accessMode === request.access_mode &&
        existing.payloadSha256 === request.payload_sha256 &&
        existing.artifactCount === request.artifact_count &&
        existing.ttlMs === (request.ttl_ms ?? null) &&
        existing.sourceSessionId === (request.source_session_id ?? null);
      if (!replayed) {
        throw shareErrors.payloadMismatch("同一 client_request_id 的请求内容不一致", {
          rule: "payload_mismatch",
          field: "client_request_id",
          next_step: "none",
          retryable: false,
        });
      }
      // 已撤销分享的旧幂等键直接返回 3218，提示客户端重置 attempt 后重新发起。
      if (existing.revokedAt !== null) throw shareErrors.revoked();
      return this.preparationData(existing, origin);
    }
    if (existing) await discardShare(store, this.deps.files, existing.id);

    const id = randomUUID();
    store.createPreparation({
      id,
      code: randomBytes(16).toString("base64url"),
      ownerId,
      clientRequestId: request.client_request_id,
      title: request.title,
      accessMode: request.access_mode,
      payloadSha256: request.payload_sha256,
      artifactCount: request.artifact_count,
      createdAt: now,
      expiresAt: now + PREPARATION_TTL_MS,
      publisherIp,
      ttlMs: request.ttl_ms ?? null,
      sourceSessionId: request.source_session_id ?? null,
    });
    return this.preparationData(store.findById(id)!, origin);
  }

  async uploadArtifact(
    ownerId: string,
    preparationId: string,
    form: { descriptor: unknown; file: unknown },
  ) {
    const { limits, store, files } = this.deps;
    const preparation = this.requireOwned(ownerId, preparationId);
    if (preparation.revokedAt !== null) {
      throw shareErrors.revoked();
    }
    if (preparation.status !== "preparing") {
      throw shareErrors.invalidRequest("分享已确认，不能再上传附件", {
        rule: "preparation_state_invalid",
        field: "preparation_id",
        next_step: "none",
        retryable: false,
      });
    }
    const descriptor = this.parseDescriptor(form.descriptor);
    const { artifact_id: artifactId } = descriptor;
    if (!isArtifactAllowed(descriptor.artifact_type, descriptor.extension, descriptor.mime_type)) {
      throw shareErrors.artifactNotAllowed(
        `不支持的附件类型: ${descriptor.artifact_type}/${descriptor.extension}`,
        {
          rule: "artifact_type_not_allowed",
          field: "artifact_type",
          artifact_id: artifactId,
          product_turn_id: descriptor.producer_product_turn_id,
          next_step: "deselect_turn",
          retryable: false,
        },
      );
    }
    if (descriptor.size_bytes > limits.maxArtifactBytes) {
      throw shareErrors.limitExceeded(`单个附件超过上限 ${limits.maxArtifactBytes} 字节`, {
        rule: "artifact_size_limit",
        artifact_id: artifactId,
        product_turn_id: descriptor.producer_product_turn_id,
        actual: descriptor.size_bytes,
        limit: limits.maxArtifactBytes,
        next_step: "deselect_turn",
        retryable: false,
      });
    }
    const uploaded = store.listArtifacts(preparation.id);
    if (
      uploaded.length >= preparation.artifactCount &&
      !uploaded.some((artifact) => artifact.artifactId === artifactId)
    ) {
      throw shareErrors.invalidRequest("附件数量超过准备时声明的数量", {
        rule: "artifact_count_limit",
        artifact_id: artifactId,
        product_turn_id: descriptor.producer_product_turn_id,
        actual: uploaded.length + 1,
        limit: preparation.artifactCount,
        next_step: "adjust_selection",
        retryable: false,
      });
    }
    if (
      store.sumArtifactBytes(preparation.id, artifactId) + descriptor.size_bytes >
      limits.maxTotalArtifactBytes
    ) {
      throw shareErrors.limitExceeded(`附件总大小超过上限 ${limits.maxTotalArtifactBytes} 字节`, {
        rule: "artifact_total_size_limit",
        artifact_id: artifactId,
        actual: store.sumArtifactBytes(preparation.id, artifactId) + descriptor.size_bytes,
        limit: limits.maxTotalArtifactBytes,
        next_step: "adjust_selection",
        retryable: false,
      });
    }

    const { file } = form;
    if (!(file instanceof File)) {
      throw shareErrors.uploadIncomplete("附件内容大小与描述不一致", {
        rule: "artifact_upload_missing",
        field: "file",
        artifact_id: artifactId,
        product_turn_id: descriptor.producer_product_turn_id,
        limit: descriptor.size_bytes,
        next_step: "retry",
        retryable: true,
      });
    }
    if (file.size !== descriptor.size_bytes) {
      throw shareErrors.uploadIncomplete("附件内容大小与描述不一致", {
        rule: "artifact_size_mismatch",
        field: "file",
        artifact_id: artifactId,
        product_turn_id: descriptor.producer_product_turn_id,
        actual: file.size,
        limit: descriptor.size_bytes,
        next_step: "check_file",
        retryable: true,
      });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (sha256Hex(bytes) !== descriptor.sha256) {
      throw shareErrors.uploadIncomplete("附件内容摘要与描述不一致", {
        rule: "artifact_sha256_mismatch",
        field: "sha256",
        artifact_id: artifactId,
        product_turn_id: descriptor.producer_product_turn_id,
        next_step: "check_file",
        retryable: true,
      });
    }
    await files.write(preparation.id, artifactId, bytes);
    store.upsertArtifact(preparation.id, {
      artifactId,
      sizeBytes: descriptor.size_bytes,
      descriptorJson: JSON.stringify(descriptor),
    });
    return {
      artifact_id: artifactId,
      size_bytes: descriptor.size_bytes,
      sha256: descriptor.sha256,
      status: "uploaded" as const,
      safety_status: "not_scanned",
    };
  }

  confirm(ownerId: string, preparationId: string, body: unknown, origin: string) {
    const { limits, store } = this.deps;
    const preparation = this.requireOwned(ownerId, preparationId);
    if (preparation.revokedAt !== null) throw shareErrors.revoked();
    if (preparation.status === "confirmed") return shareRecordData(preparation, origin);

    const payload = parseRequest(confirmRequestSchema, body, "确认请求");
    const disclosure = (body as { disclosure_confirmation?: unknown }).disclosure_confirmation;
    if (!disclosureSchema.safeParse(disclosure).success) throw shareErrors.disclosureRequired();
    const rows = (body as { projection: { rows: unknown[] } }).projection.rows;
    if (rows.length > limits.maxRows) {
      throw shareErrors.limitExceeded(`rows 数量超过上限 ${limits.maxRows}`, {
        rule: "rows_limit",
        field: "projection.rows",
        actual: rows.length,
        limit: limits.maxRows,
        next_step: "adjust_selection",
        retryable: false,
      });
    }

    const artifacts = store.listArtifacts(preparation.id);
    if (artifacts.length !== preparation.artifactCount) {
      throw shareErrors.uploadIncomplete(
        `已上传 ${artifacts.length} 个附件，准备时声明了 ${preparation.artifactCount} 个`,
        {
          rule: "artifact_upload_missing",
          field: "artifact_count",
          actual: artifacts.length,
          limit: preparation.artifactCount,
          next_step: "retry",
          retryable: true,
        },
      );
    }
    // 先校验公开结构与附件归属，再对原始请求验证摘要，不能靠删字段通过校验。
    const descriptors = artifacts.map(
      (artifact) => JSON.parse(artifact.descriptorJson) as ArtifactDescriptor,
    );
    validateShareContentBlocks(payload.projection.content_blocks, rows, descriptors);
    this.verifyIntegrity({
      body,
      rows,
      descriptors,
      declared: payload.integrity,
      contentBlocks: payload.projection.content_blocks,
      expectedPayloadSha256: preparation.payloadSha256,
    });

    const now = this.deps.now();
    store.confirm(preparation.id, {
      rowsJson: JSON.stringify(rows),
      contentBlocksJson:
        payload.projection.content_blocks === undefined
          ? null
          : JSON.stringify(payload.projection.content_blocks),
      contentBlocksSha256: payload.integrity.content_blocks_sha256 ?? null,
      projectionSha256: payload.integrity.projection_sha256,
      artifactSetSha256: payload.integrity.artifact_set_sha256,
      confirmedAt: now,
      expiresAt: now + (preparation.ttlMs ?? limits.ttlMs),
    });
    return shareRecordData(store.findById(preparation.id)!, origin);
  }

  private verifyIntegrity(input: {
    body: unknown;
    rows: unknown[];
    contentBlocks?: unknown[];
    descriptors: ArtifactDescriptor[];
    declared: {
      projection_sha256: string;
      artifact_set_sha256: string;
      content_blocks_sha256?: string;
    };
    expectedPayloadSha256: string;
  }): void {
    const sortedDescriptors = [...input.descriptors].sort((left, right) =>
      left.artifact_id.localeCompare(right.artifact_id),
    );
    let actual: { payload: string; projection: string; artifactSet: string };
    try {
      actual = {
        payload: sha256CanonicalJson(input.body),
        projection: sha256CanonicalJson(input.rows),
        artifactSet: sha256CanonicalJson(sortedDescriptors),
      };
    } catch {
      throw shareErrors.payloadMismatch("确认请求包含无法规范化的内容", {
        rule: "integrity_compute_failed",
        next_step: "none",
        retryable: false,
      });
    }
    if (
      input.contentBlocks === undefined
        ? input.declared.content_blocks_sha256 !== undefined
        : sha256CanonicalJson(input.contentBlocks) !== input.declared.content_blocks_sha256
    ) {
      throw shareErrors.payloadMismatch("工作流或工具快照与声明的摘要不一致", {
        rule: "integrity_mismatch",
        field: "integrity.content_blocks_sha256",
        next_step: "retry",
        retryable: false,
      });
    }
    if (actual.payload !== input.expectedPayloadSha256) {
      throw shareErrors.payloadMismatch("确认请求体与准备时声明的 payload_sha256 不一致", {
        rule: "integrity_mismatch",
        field: "payload_sha256",
        next_step: "retry",
        retryable: false,
      });
    }
    if (actual.projection !== input.declared.projection_sha256) {
      throw shareErrors.payloadMismatch("投影内容与声明的 projection_sha256 不一致", {
        rule: "integrity_mismatch",
        field: "integrity.projection_sha256",
        next_step: "retry",
        retryable: false,
      });
    }
    if (actual.artifactSet !== input.declared.artifact_set_sha256) {
      throw shareErrors.payloadMismatch("附件集合与声明的 artifact_set_sha256 不一致", {
        rule: "integrity_mismatch",
        field: "integrity.artifact_set_sha256",
        next_step: "retry",
        retryable: false,
      });
    }
  }

  private parseDescriptor(raw: unknown): ArtifactDescriptor {
    let parsed: unknown;
    try {
      parsed = typeof raw === "string" ? JSON.parse(raw) : undefined;
    } catch {
      parsed = undefined;
    }
    return parseRequest(artifactDescriptorSchema, parsed, "附件描述");
  }

  /** 准备只对创建它的所有者可见；非所有者与不存在一律按不存在处理。 */
  private requireOwned(ownerId: string, id: string): ShareRecord {
    const share = this.deps.store.findById(id);
    if (!share || share.ownerId !== ownerId) throw shareErrors.notFound();
    if (share.expiresAt <= this.deps.now()) throw shareErrors.expired();
    return share;
  }

  private preparationData(share: ShareRecord, origin: string) {
    const base = {
      preparation_id: share.id,
      access_mode: share.accessMode,
      expires_at: share.expiresAt,
    };
    return share.status === "confirmed"
      ? { ...base, status: "confirmed" as const, share: shareRecordData(share, origin) }
      : { ...base, status: "preparing" as const };
  }
}
