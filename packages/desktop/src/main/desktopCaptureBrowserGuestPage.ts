import type {
  CaptureBrowserGuestPageClip,
  CaptureBrowserGuestPageRequest,
  CaptureBrowserGuestPageResult,
} from "@tcode/shared";
import { PlatformChannels } from "@tcode/shared";
import { ipcMain, webContents } from "electron";

/** 同一 guest 的截图请求串行化；`late` 表示已超时但底层 capturePage 尚未结算。 */
const inFlightCaptures = new Map<number, { late: boolean }>();

/** 隐藏/被遮挡的窗口可能永远不出帧；有界等待让 renderer 侧的导出互斥能解锁。 */
const CAPTURE_DEADLINE_MS = 15_000;

/** 迟到取帧强制释放上限，避免窗口恢复后同一个 guest 永久无法截图。 */
const LATE_CAPTURE_RELEASE_MS = 2 * CAPTURE_DEADLINE_MS;

/**
 * 把 guest CSS px 的裁剪区域换算成实际帧像素。比例取「帧宽 / CSS 视口宽」，
 * 兼容高分屏、小数缩放和自由视口；边界向外取整并裁去视口外区域。
 */
export function resolveGuestCaptureCropRect(
  clip: CaptureBrowserGuestPageClip,
  image: { width: number; height: number },
): { x: number; y: number; width: number; height: number } | null {
  const values = [clip.x, clip.y, clip.width, clip.height, clip.viewportWidth, clip.viewportHeight];
  if (!values.every(Number.isFinite) || clip.viewportWidth <= 0 || clip.viewportHeight <= 0) {
    return null;
  }
  const scaleX = image.width / clip.viewportWidth;
  const scaleY = image.height / clip.viewportHeight;
  const left = Math.max(0, Math.floor(clip.x * scaleX));
  const top = Math.max(0, Math.floor(clip.y * scaleY));
  const right = Math.min(image.width, Math.ceil((clip.x + clip.width) * scaleX));
  const bottom = Math.min(image.height, Math.ceil((clip.y + clip.height) * scaleY));
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * 注册内置浏览器 guest 页面截图 IPC。
 * 仅允许嵌入该 guest 的宿主窗口（hostWebContents === sender）发起请求。
 */
export function registerDesktopCaptureBrowserGuestPageIpcHandler(logger: {
  warn: (...args: unknown[]) => void;
}) {
  ipcMain.handle(
    PlatformChannels.CaptureBrowserGuestPage,
    async (
      event,
      payload: CaptureBrowserGuestPageRequest,
    ): Promise<CaptureBrowserGuestPageResult> => {
      const guestId = payload?.webContentsId;
      if (typeof guestId !== "number" || !Number.isInteger(guestId) || guestId <= 0) {
        return { success: false, error: "guest_not_found" };
      }
      const guest = webContents.fromId(guestId);
      if (!guest || guest.isDestroyed()) {
        return { success: false, error: "guest_not_found" };
      }
      if (guest.hostWebContents?.id !== event.sender.id) {
        return { success: false, error: "guest_not_owned" };
      }
      const busy = inFlightCaptures.get(guestId);
      if (busy) {
        if (busy.late) {
          logger.warn(
            `[capture-browser-guest-page] 拒绝新的截图：上一次已超时、底层取帧尚未结算 guest=${guestId}`,
          );
        }
        return { success: false, error: "capture_in_progress" };
      }
      const entry = { late: false };
      inFlightCaptures.set(guestId, entry);
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let lateRelease: ReturnType<typeof setTimeout> | undefined;
      const release = () => {
        if (lateRelease) clearTimeout(lateRelease);
        guest.removeListener("destroyed", release);
        if (inFlightCaptures.get(guestId) === entry) inFlightCaptures.delete(guestId);
      };
      guest.once("destroyed", release);
      const capture = (async () => guest.capturePage())();
      void capture.then(release, release);
      try {
        const image = await Promise.race([
          capture,
          new Promise<never>((_, reject) => {
            deadline = setTimeout(() => reject(new Error("capture_timeout")), CAPTURE_DEADLINE_MS);
          }),
        ]);
        let frame = image;
        if (payload.clip) {
          const crop = resolveGuestCaptureCropRect(payload.clip, image.getSize());
          if (!crop) return { success: false, error: "clip_out_of_view" };
          frame = image.crop(crop);
        }
        const png = frame.toPNG();
        if (png.byteLength === 0) {
          return { success: false, error: "capture_failed" };
        }
        return { success: true, data: Uint8Array.from(png).buffer };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn(`[capture-browser-guest-page] 截图失败 guest=${guestId} error=${message}`);
        if (message === "capture_timeout" && inFlightCaptures.get(guestId) === entry) {
          entry.late = true;
          lateRelease = setTimeout(() => {
            if (inFlightCaptures.get(guestId) !== entry) return;
            logger.warn(
              `[capture-browser-guest-page] 迟到的取帧超过 ${LATE_CAPTURE_RELEASE_MS}ms 仍未结算，强制释放 guest=${guestId}`,
            );
            release();
          }, LATE_CAPTURE_RELEASE_MS - CAPTURE_DEADLINE_MS);
        }
        return {
          success: false,
          error: message === "capture_timeout" ? "capture_timeout" : "capture_failed",
        };
      } finally {
        if (deadline) clearTimeout(deadline);
      }
    },
  );
}
