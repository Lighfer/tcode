import {
  PROTOCOL_V4_LIMITS,
  TCODE_ATTACHMENT_FAULT_CODES,
  TCodeAttachmentFaultError,
} from "@tcode/shared/tcode-protocol-v4";
import { isOfficePreviewPayload, isTextLikePreviewPayload } from "@tcode/shared";

/**
 * 附件/artifact 读取共享同一个 TTL/字节预算缓存。
 * `bytes` 为 null 表示读还在飞：此时它不计入预算，也不会被按预算逐出（逐出一个正在被
 * await 的条目只会让下一块重新读一遍整份文件，正是这张表要消灭的事）。
 */
interface BinaryReadCacheEntry {
  sessionId: string;
  accessedAt: number;
  bytes: number | null;
  payload: Promise<{ bytes: Uint8Array; mediaType: string }>;
}

export class GatewayBinaryReadCache {
  private readonly entries = new Map<string, BinaryReadCacheEntry>();
  private totalBytes = 0;

  constructor(private readonly now: () => number) {}

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  getOrLoad(
    sessionId: string,
    key: string,
    loader: () => Promise<{ bytes: Uint8Array; mediaType: string }>,
  ): Promise<{ bytes: Uint8Array; mediaType: string }> {
    const now = this.now();
    this.prune(now);
    const cached = this.entries.get(key);
    if (cached) {
      cached.accessedAt = now;
      return cached.payload;
    }

    const payload = loader()
      .then((result) => {
        const current = this.entries.get(key);
        if (current) {
          current.bytes = result.bytes.byteLength;
          this.totalBytes += result.bytes.byteLength;
          this.prune(this.now());
        }
        return result;
      })
      .catch((error: unknown) => {
        this.deleteEntry(key);
        throw error;
      });
    this.entries.set(key, { sessionId, accessedAt: now, bytes: null, payload });
    return payload;
  }

  readAttachmentPayload(
    readSessionAttachment: (
      sessionId: string,
      input: {
        ref: string;
        mime: string;
        maxBytes: number;
        messageId?: string;
        attachmentIndex?: number;
      },
    ) => Promise<{ bytes: Uint8Array; mediaType: string }>,
    sessionId: string,
    ref: string,
    mime: string,
    messageId?: string,
    attachmentIndex?: number,
    allowGeneric = false,
  ): Promise<{ bytes: Uint8Array; mediaType: string }> {
    // 首段标签 `att`：与 dwf 产物字节共用同一张表，靠首段隔离。
    const key = `att\u0000${sessionId}\u0000${messageId ?? "legacy"}\u0000${attachmentIndex ?? -1}\u0000${ref}`;
    // 预览读取曾复用上传的 20MiB 总量上限；video 使用已有全局输入上限，image 和上传事务保持原边界。
    const maxBytes =
      allowGeneric || mime.startsWith("video/")
        ? PROTOCOL_V4_LIMITS.attachmentPreviewMaxBytes
        : PROTOCOL_V4_LIMITS.attachmentMaxBytes;
    return this.getOrLoad(sessionId, key, async () => {
      const result = await readSessionAttachment(sessionId, {
        ref,
        mime,
        maxBytes,
        ...(messageId ? { messageId } : {}),
        ...(attachmentIndex !== undefined ? { attachmentIndex } : {}),
      });
      const resultMime = result.mediaType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      if (
        !allowGeneric &&
        !resultMime.startsWith("image/") &&
        !resultMime.startsWith("video/") &&
        resultMime !== "application/pdf" &&
        !isTextLikePreviewPayload(resultMime, mime) &&
        !isOfficePreviewPayload(resultMime, mime)
      ) {
        throw new TCodeAttachmentFaultError(TCODE_ATTACHMENT_FAULT_CODES.previewNotMedia);
      }
      if (result.bytes.byteLength > maxBytes) {
        throw new TCodeAttachmentFaultError(TCODE_ATTACHMENT_FAULT_CODES.previewTooLarge);
      }
      return result;
    });
  }

  clearSession(sessionId: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.sessionId === sessionId) this.deleteEntry(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.totalBytes = 0;
  }

  private prune(now = this.now()): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.accessedAt > PROTOCOL_V4_LIMITS.attachmentReadCacheTtlMs) {
        this.deleteEntry(key);
      }
    }
    if (this.totalBytes <= PROTOCOL_V4_LIMITS.attachmentReadCacheMaxBytes) return;
    const oldest = Array.from(this.entries.entries())
      .filter(([, entry]) => entry.bytes !== null)
      .sort((left, right) => left[1].accessedAt - right[1].accessedAt);
    for (const [key] of oldest) {
      this.deleteEntry(key);
      if (this.totalBytes <= PROTOCOL_V4_LIMITS.attachmentReadCacheMaxBytes) break;
    }
  }

  private deleteEntry(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.totalBytes = Math.max(0, this.totalBytes - (entry.bytes ?? 0));
  }
}
