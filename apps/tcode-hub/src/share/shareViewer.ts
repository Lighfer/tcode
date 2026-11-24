import type { ShareArtifactRecord, ShareRecord } from "../store/shares.js";
import { parseRequest, type ShareDeps } from "./shareDeps.js";
import { shareErrors } from "./shareErrors.js";
import { ShareFiles } from "./shareFiles.js";
import { continuationRequestSchema, SHARE_SCHEMA_VERSION } from "./shareWire.js";

/** 预览用的附件下载地址有效期。 */
const PREVIEW_URL_TTL_MS = 60 * 60 * 1000;
/** 导入授权及其附件下载地址的有效期，不超过分享自身的过期时间。 */
const IMPORT_GRANT_TTL_MS = 60 * 60 * 1000;

type Purpose = "preview" | "import";

interface ArtifactDownload {
  artifact: ShareArtifactRecord;
  /** 相对分享附件根目录的存放路径。 */
  relativePath: string;
}

/** 访问链路：按访问矩阵放行预览、导入与附件下载，并签发限时下载地址。 */
export class ShareViewer {
  constructor(private readonly deps: ShareDeps) {}

  preview(code: string, ownerId: string | null, origin: string) {
    const share = this.authorize(code, ownerId, "preview");
    const expiresAt = Math.min(this.deps.now() + PREVIEW_URL_TTL_MS, share.expiresAt);
    return {
      schema_version: SHARE_SCHEMA_VERSION,
      share: this.publicMetadata(share),
      rows: JSON.parse(share.rowsJson!) as unknown[],
      ...(share.contentBlocksJson === null
        ? {}
        : { content_blocks: JSON.parse(share.contentBlocksJson) as unknown[] }),
      artifacts: this.artifactsWithUrls(share, origin, expiresAt, "url"),
      integrity: this.integrity(share),
    };
  }

  continuation(code: string, ownerId: string | null, body: unknown, origin: string) {
    const request = parseRequest(continuationRequestSchema, body, "导入请求");
    const share = this.authorize(code, ownerId, "import");
    if (request.schema_version > SHARE_SCHEMA_VERSION) {
      throw shareErrors.invalidRequest("schema_version 高于 Hub 支持的版本");
    }
    const expiresAt = Math.min(this.deps.now() + IMPORT_GRANT_TTL_MS, share.expiresAt);
    return {
      schema_version: SHARE_SCHEMA_VERSION,
      import_grant_id: this.deps.signer.importGrantId(code, request.client_request_id),
      import_grant_expires_at: expiresAt,
      share: { ...this.publicMetadata(share), share_id: share.id },
      rows: JSON.parse(share.rowsJson!) as unknown[],
      ...(share.contentBlocksJson === null
        ? {}
        : { content_blocks: JSON.parse(share.contentBlocksJson) as unknown[] }),
      artifacts: this.artifactsWithUrls(share, origin, expiresAt, "download_url"),
      integrity: this.integrity(share),
    };
  }

  /** 附件下载只认签名：签名覆盖分享码、附件 ID 与过期时间，任何一项被改动都会失效。 */
  resolveArtifact(
    code: string,
    artifactId: string,
    expiresAt: number,
    signature: string,
  ): ArtifactDownload {
    const { signer, store, now } = this.deps;
    if (
      !Number.isSafeInteger(expiresAt) ||
      expiresAt <= now() ||
      !signer.verifyArtifact(code, artifactId, expiresAt, signature)
    ) {
      throw shareErrors.invalidLink();
    }
    const share = store.findByCode(code);
    if (!share || share.status !== "confirmed") throw shareErrors.notFound();
    if (share.expiresAt <= now()) throw shareErrors.expired();
    if (share.revokedAt !== null) throw shareErrors.revoked();
    const artifact = store.findArtifact(share.id, artifactId);
    if (!artifact) throw shareErrors.notFound();
    return { artifact, relativePath: `/${share.id}/${ShareFiles.fileName(artifactId)}` };
  }

  private authorize(code: string, ownerId: string | null, purpose: Purpose): ShareRecord {
    const share = this.deps.store.findByCode(code);
    if (!share || share.status !== "confirmed") throw shareErrors.notFound();
    const isOwner = ownerId !== null && ownerId === share.ownerId;
    if (share.accessMode === "private" && !isOwner) {
      throw ownerId === null ? shareErrors.viewAuthRequired() : shareErrors.notFound();
    }
    if (share.expiresAt <= this.deps.now()) throw shareErrors.expired();
    if (share.revokedAt !== null) throw shareErrors.revoked();
    if (purpose === "import" && share.accessMode === "public_readonly" && !isOwner) {
      throw shareErrors.importNotAllowed();
    }
    return share;
  }

  private publicMetadata(share: ShareRecord) {
    return {
      title: share.title,
      access_mode: share.accessMode,
      created_at: share.confirmedAt!,
      expires_at: share.expiresAt,
    };
  }

  private integrity(share: ShareRecord) {
    return {
      projection_sha256: share.projectionSha256!,
      ...(share.contentBlocksSha256 === null
        ? {}
        : { content_blocks_sha256: share.contentBlocksSha256 }),
      artifact_set_sha256: share.artifactSetSha256!,
    };
  }

  /** 描述原样回显，仅追加下载地址字段；客户端复核摘要时会剔除这些字段。 */
  private artifactsWithUrls(
    share: ShareRecord,
    origin: string,
    expiresAt: number,
    urlKey: "url" | "download_url",
  ) {
    return this.deps.store.listArtifacts(share.id).map((artifact) => {
      const signature = this.deps.signer.signArtifact(share.code, artifact.artifactId, expiresAt);
      const query = new URLSearchParams({ exp: String(expiresAt), sig: signature });
      const url = `${origin}/api/v1/shares/${encodeURIComponent(share.code)}/artifacts/${encodeURIComponent(artifact.artifactId)}?${query}`;
      return {
        ...(JSON.parse(artifact.descriptorJson) as Record<string, unknown>),
        [urlKey]: url,
        [`${urlKey}_expires_at`]: expiresAt,
      };
    });
  }
}
