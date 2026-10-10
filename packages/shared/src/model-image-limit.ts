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
