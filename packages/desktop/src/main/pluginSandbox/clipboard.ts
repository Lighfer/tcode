import { clipboard, ClipboardItem, nativeImage, type NativeImage } from "electron";

/** 写入裁剪后的截图，保留Windows位图规范化；只在原生异步PNG写入完成后返回。 */
export async function copySandboxImageToClipboard(cropped: NativeImage): Promise<void> {
  const image =
    process.platform === "win32"
      ? nativeImage.createFromBitmap(cropped.toBitmap(), cropped.getSize())
      : cropped;
  // Electron44移除同步writeImage；PNG编码与原生写入失败直接交给原IPC调用方。
  await clipboard.write([
    new ClipboardItem({
      "image/png": new Blob([Uint8Array.from(image.toPNG())], { type: "image/png" }),
    }),
  ]);
}
