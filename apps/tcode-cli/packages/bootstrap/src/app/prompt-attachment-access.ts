import { isAbsolute, posix as posixPath, win32 as win32Path } from "node:path";
import type {
  FileSystemPort,
  MessageId,
  SessionId,
  SessionStorePort,
  ToolArtifactStorePort,
  TraceContext,
} from "@tcode/contracts";
import {
  TCODE_ATTACHMENT_FAULT_CODES,
  TCodeAttachmentFaultError,
} from "@tcode/shared/tcode-protocol-v4";
import { decodePromptAttachmentDataUrl } from "./prompt-attachment-data-url.js";
import type { TCodeApp } from "./types.js";

type AttachmentAccess = Pick<
  TCodeApp,
  | "readToolResultArtifact"
  | "writePromptAttachment"
  | "readPromptAttachment"
  | "statPromptAttachment"
  | "resolvePromptAttachmentPreviewSource"
>;

export function createPromptAttachmentAccess(input: {
  artifactStore: ToolArtifactStorePort;
  fileSystemPort: FileSystemPort;
  sessionId: SessionId;
  sessionStore: SessionStorePort;
  traceContext: TraceContext;
}): AttachmentAccess {
  const { artifactStore, fileSystemPort, sessionId, sessionStore, traceContext } = input;
  const resolvePromptAttachment = async (req: {
    ref: string;
    mime: string;
    messageId?: string;
    attachmentIndex?: number;
  }): Promise<{ ref: string; mediaType: string; artifactUri?: string }> => {
    let ref = req.ref;
    let mediaType = req.mime;
    let artifactUri: string | undefined;
    if (req.messageId && req.attachmentIndex !== undefined) {
      // 预览单个附件曾通过 messages() 解码整段会话；按 session/message 定点读取即可。
      const persistedMessage = await sessionStore.messageWithParts({
        sessionID: sessionId,
        messageID: req.messageId as MessageId,
      });
      const persistedAttachment = persistedMessage?.parts.filter((part) => part.type === "file")[
        req.attachmentIndex
      ];
      if (persistedAttachment?.type === "file") {
        mediaType = persistedAttachment.mime;
        // 同一 message/index 必须优先取不可变副本，避免热态预览与冷恢复 artifact 不一致。
        artifactUri =
          persistedAttachment.metadata?.artifactUri ??
          (persistedAttachment.url.startsWith("tcode-artifact://")
            ? persistedAttachment.url
            : undefined);
        // 无路径文本附件（粘贴、Web）上传成 artifact 后，FilePart.url 可能只剩文件名；
        // 只有绝对路径才是可读的原始位置，其余继续使用已由当前行授权的 request ref。
        const persistedUrl = persistedAttachment.url;
        ref =
          artifactUri ??
          (!persistedUrl.startsWith("data:") &&
          (posixPath.isAbsolute(persistedUrl) || win32Path.isAbsolute(persistedUrl))
            ? persistedUrl
            : req.ref);
      }
    }
    return { ref, mediaType, ...(artifactUri ? { artifactUri } : {}) };
  };

  return {
    readToolResultArtifact: (uri) =>
      artifactStore.readToolResultArtifact({ uri, trace: traceContext }),
    writePromptAttachment: async (req) => {
      const artifact = await artifactStore.writeToolResultArtifact({
        content: `data:${req.mime};base64,${Buffer.from(req.bytes).toString("base64")}`,
        contentType: "text/plain",
        retention: "session",
        sessionId,
        toolCallId: `prompt-attachment-upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        toolName: "prompt-attachment:upload",
        trace: traceContext,
      });
      if (
        req.mime.startsWith("image/") ||
        req.mime.startsWith("video/") ||
        req.mime.split(";", 1)[0]?.trim().toLowerCase() === "application/pdf"
      ) {
        void artifactStore
          .primeMediaAttachmentPath?.({
            bytes: req.bytes,
            mediaType: req.mime,
            uri: artifact.uri,
          })
          .catch(() => undefined);
      }
      return { ref: artifact.uri };
    },
    readPromptAttachment: async (req) => {
      const { ref, mediaType } = await resolvePromptAttachment(req);
      if (ref.startsWith("tcode-artifact://")) {
        const artifact = await artifactStore.readToolResultArtifact({
          uri: ref,
          trace: traceContext,
        });
        return decodePromptAttachmentDataUrl(artifact.content, mediaType, req.maxBytes);
      }
      const read = await fileSystemPort.readBinaryFile({
        path: ref,
        maxBytes: req.maxBytes,
        trace: traceContext,
      });
      return { bytes: read.content, mediaType };
    },
    statPromptAttachment: async (req) => {
      const { ref, mediaType, artifactUri } = await resolvePromptAttachment(req);
      if (artifactUri) {
        if (!artifactStore.statToolResultArtifact) {
          throw new TCodeAttachmentFaultError(TCODE_ATTACHMENT_FAULT_CODES.statUnsupported);
        }
        const result = await artifactStore.statToolResultArtifact({
          uri: artifactUri,
          trace: traceContext,
        });
        // 上传附件按 data URL 落盘；预检字节数必须取解码后的原始字节，而不是文件长度。
        if (result.dataUrlPayloadBytes === undefined) {
          throw new Error("fault.attachment.previewArtifactInvalid");
        }
        return {
          totalBytes: result.dataUrlPayloadBytes,
          mediaType,
          ...(result.mtimeMs === undefined ? {} : { mtimeMs: result.mtimeMs }),
        };
      }
      const result = await fileSystemPort.stat({ path: ref, trace: traceContext });
      if (result.kind !== "file") {
        throw new TCodeAttachmentFaultError(TCODE_ATTACHMENT_FAULT_CODES.statNotFile);
      }
      return {
        totalBytes: result.sizeBytes,
        mediaType,
        ...(result.mtimeMs === undefined ? {} : { mtimeMs: result.mtimeMs }),
      };
    },
    resolvePromptAttachmentPreviewSource: async (req) => {
      const resolved = await resolvePromptAttachment(req);
      if (!resolved.mediaType.startsWith("video/")) return { kind: "chunked" };
      if (resolved.artifactUri) {
        if (!artifactStore.ensureMediaAttachmentPath) return { kind: "chunked" };
        try {
          const materialized = await artifactStore.ensureMediaAttachmentPath({
            uri: resolved.artifactUri,
            mediaType: resolved.mediaType,
          });
          if (materialized.status === "ready" && materialized.path.trim()) {
            return {
              kind: "local_path",
              path: materialized.path,
              mediaType: resolved.mediaType,
            };
          }
        } catch {
          // artifact 仍是不可变事实；派生文件失败只允许回到 artifact chunk。
        }
        return { kind: "chunked" };
      }
      if (isAbsolute(resolved.ref)) {
        return {
          kind: "local_path",
          path: resolved.ref,
          mediaType: resolved.mediaType,
        };
      }
      return { kind: "chunked" };
    },
  };
}
