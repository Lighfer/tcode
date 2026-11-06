import type { IpcMainInvokeEvent, WebContents } from "electron";
import type { PluginSandboxRegistryPort } from "./contract.js";
import { sandboxCaptureSchema, scaleCaptureRect } from "./capture.js";
import { copySandboxImageToClipboard } from "./clipboard.js";

/** 单次截图IPC适配；登记与guest仍归Main Host，跨capture等待后按捕获的原实例重验。 */
export function createSandboxCaptureHandler(
  registry: PluginSandboxRegistryPort,
  getGuest: (id: string) => WebContents | undefined,
) {
  return async (event: IpcMainInvokeEvent, value: unknown): Promise<void> => {
    const request = sandboxCaptureSchema.parse(value);
    const record = registry.get(request.sandboxId);
    const guest = getGuest(request.sandboxId);
    const isCurrent = () =>
      record &&
      registry.get(request.sandboxId) === record &&
      record.ownerWebContentsId === event.sender.id &&
      record.initId === request.initId &&
      !event.sender.isDestroyed() &&
      guest &&
      !guest.isDestroyed() &&
      getGuest(request.sandboxId) === guest;
    if (!isCurrent() || !guest) throw new Error("插件截图实例已失效");
    const captured = await guest.capturePage();
    // 截图期间页面可能释放或换代；旧请求不能写入另一页面的图像。
    if (!isCurrent()) throw new Error("插件截图实例已失效");
    const cropped = captured.crop(scaleCaptureRect(request, captured.getSize()));
    await copySandboxImageToClipboard(cropped);
  };
}
