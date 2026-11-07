import {
  modelMessageContentToText,
  type ModelInputFormat,
  type ModelMessageContentBlock,
} from "./index.js";

export type UnsupportedModelInputMediaKind = "image input" | "PDF input" | "video input";

export function isProviderVisibleModelInputMediaBlock(block: ModelMessageContentBlock): boolean {
  return (
    block.type === "image" ||
    isProviderVisiblePdfModelInputBlock(block) ||
    isProviderVisibleVideoModelInputBlock(block)
  );
}

export function isProviderVisiblePdfModelInputBlock(block: ModelMessageContentBlock): boolean {
  return (
    block.type === "file" &&
    block.mediaType.split(";", 1)[0]?.trim().toLowerCase() === "application/pdf" &&
    block.dataUrl !== undefined &&
    // PDF 提取文本为空字符串时，adapter 会回退发送 file-data。
    // 只有非空文本能替代 provider-visible PDF 文件数据。
    (block.text === undefined || block.text.length === 0)
  );
}

export function isProviderVisibleVideoModelInputBlock(block: ModelMessageContentBlock): boolean {
  return (
    (block.type === "video" || block.type === "file") &&
    block.mediaType.toLowerCase().startsWith("video/") &&
    block.dataUrl !== undefined
  );
}

export function getUnsupportedModelInputMediaKind(
  block: ModelMessageContentBlock,
  inputFormat: ModelInputFormat,
): UnsupportedModelInputMediaKind | undefined {
  if (block.type === "image" && !inputFormat.supportsImage) {
    return "image input";
  }
  if (isProviderVisiblePdfModelInputBlock(block) && !inputFormat.supportsPdf) {
    return "PDF input";
  }
  if (isProviderVisibleVideoModelInputBlock(block) && !inputFormat.supportsVideo) {
    return "video input";
  }
  return undefined;
}

/**
 * 生成“所选模型不支持该类媒体输入”时替换媒体块的省略占位，用户附件与工具结果（含 MCP 图片）共用。
 *
 * 占位文字是模型可见的。只写“Attached image”这类附件名时，模型会把它当成已经看过图片而编造画面；
 * 因此除了说明已省略和原因，还要明确模型看不到该媒体、不得描述或猜测其内容，并在内容重要时告知用户。
 */
export function createUnsupportedModelInputMediaText(
  block: ModelMessageContentBlock,
  unsupportedKind: UnsupportedModelInputMediaKind,
): string {
  const placeholder = modelMessageContentToText([block]) || "[Attached media]";
  return (
    `${placeholder}\n` +
    `[Media omitted from provider request because the selected model does not support ${unsupportedKind}. ` +
    "You cannot see it: do not describe or guess its content, and if it matters, tell the user you could not view it.]"
  );
}
