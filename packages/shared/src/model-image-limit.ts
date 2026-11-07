/** 只读取模型事实，不访问配置、文件或网络；UI预检与Agent准入复用同一比较规则。 */
export function getModelImageLimitIssue(
  format:
    | { readonly supportsImage?: boolean | null; readonly maxImages?: number | null }
    | null
    | undefined,
  imageCount: number,
): {
  readonly code: "IMAGE_COUNT_LIMIT_EXCEEDED";
  readonly imageCount: number;
  readonly maxImages: number;
} | null {
  const maxImages = format?.maxImages;
  return format?.supportsImage && maxImages != null && imageCount > maxImages
    ? { code: "IMAGE_COUNT_LIMIT_EXCEEDED", imageCount, maxImages }
    : null;
}

/**
 * 判断本次要发送的图片是否会被所选模型整体省略。
 *
 * 只有 `supportsImage` 明确为 false 才判定为不支持：未声明（undefined/null）时有效值可能来自更低一层的
 * 配置，无法断定，不能向用户误报。只用于提示，不改变发送准入。
 */
export function getModelImageInputUnsupportedIssue(
  format: { readonly supportsImage?: boolean | null } | null | undefined,
  imageCount: number,
): { readonly code: "IMAGE_INPUT_UNSUPPORTED"; readonly imageCount: number } | null {
  return format?.supportsImage === false && imageCount > 0
    ? { code: "IMAGE_INPUT_UNSUPPORTED", imageCount }
    : null;
}

export function countImageAttachments(
  attachments:
    | readonly {
        readonly type?: string;
        readonly mimeType?: string;
        readonly mime?: string;
        readonly path?: string;
        readonly filename?: string;
        readonly fileName?: string;
      }[]
    | undefined,
): number {
  return (attachments ?? []).filter((attachment) => {
    if (attachment.type === "url") return false;
    const mime = attachment.mimeType ?? attachment.mime;
    return (
      attachment.type === "image" ||
      (mime
        ? mime.toLowerCase().startsWith("image/")
        : /\.(?:png|jpe?g|gif|webp|avif|bmp|tiff?)$/i.test(
            attachment.path ?? attachment.filename ?? attachment.fileName ?? "",
          ))
    );
  }).length;
}
