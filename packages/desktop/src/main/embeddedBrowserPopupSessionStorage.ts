import { randomUUID } from "node:crypto";
import type { WebContents } from "electron";

/** 会话副本仅在可信 main/preload 之间传递，不进入 Renderer 标签状态或日志。 */
export interface PopupSessionStorageSeed {
  origin: string;
  entries: [string, string][];
}

interface PendingPopupStorage {
  hostWebContentsId: number;
  guestWebContentsId?: number;
  seed: PopupSessionStorageSeed;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
}

function httpOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/** window.open 显式断开 opener 时，不应通过宿主重新引入会话副本。 */
function excludesOpener(features: string): boolean {
  return features.split(",").some((feature) => {
    const [name, rawValue] = feature.trim().toLowerCase().split("=");
    return (
      (name === "noopener" || name === "noreferrer") &&
      rawValue !== "0" &&
      rawValue !== "no" &&
      rawValue !== "false"
    );
  });
}

function isStorageSeed(value: unknown, origin: string): value is PopupSessionStorageSeed {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PopupSessionStorageSeed>;
  return (
    candidate.origin === origin &&
    Array.isArray(candidate.entries) &&
    candidate.entries.every(
      (entry) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string" &&
        typeof entry[1] === "string",
    )
  );
}

/**
 * 统一持有派生 webview 首次导航所需的会话副本。
 *
 * window.open 被宿主改成独立 webview 后，Chromium 不再自动复制 sessionStorage。
 * 随机标识负责关联创建请求，数据始终留在 main，最终只由绑定 guest 的同源主 frame
 * 同步领取一次；后续重载继续使用 Chromium 已写入的存储，不会覆盖子页的修改。
 */
export class EmbeddedBrowserPopupSessionStorage {
  private readonly pending = new Map<string, PendingPopupStorage>();
  private readonly openerExclusions = new Map<
    string,
    { sourceId: number; targetUrl: string; timer: ReturnType<typeof setTimeout> }
  >();
  private readonly lifetimeMs: number;

  constructor(options: { lifetimeMs?: number } = {}) {
    this.lifetimeMs = options.lifetimeMs ?? 60_000;
  }

  async prepare(
    source: WebContents,
    hostWebContentsId: number,
    targetUrl: string,
    features: string,
  ): Promise<string | undefined> {
    if (source.isDestroyed()) return undefined;
    const linkExcludesOpener = this.takeOpenerExclusion(source.id, targetUrl);
    if (linkExcludesOpener || excludesOpener(features)) return undefined;
    const origin = httpOrigin(source.getURL());
    if (!origin || origin !== httpOrigin(targetUrl)) return undefined;
    // 此脚本不读 localStorage、Cookie 或业务接口；副本只包含当前来源自己的 sessionStorage。
    const seed: unknown = await source.executeJavaScript(`(() => {
      const entries = [];
      for (let index = 0; index < sessionStorage.length; index += 1) {
        const key = sessionStorage.key(index);
        if (key !== null) entries.push([key, sessionStorage.getItem(key)]);
      }
      return { origin: location.origin, entries };
    })()`);
    if (
      source.isDestroyed() ||
      httpOrigin(source.getURL()) !== origin ||
      !isStorageSeed(seed, origin)
    ) {
      return undefined;
    }
    const transferId = randomUUID();
    const timer = setTimeout(() => this.release(transferId), this.lifetimeMs);
    timer.unref();
    this.pending.set(transferId, {
      hostWebContentsId,
      seed,
      expiresAt: Date.now() + this.lifetimeMs,
      timer,
    });
    return transferId;
  }

  /** 创建参数只有同一宿主、尚未绑定且未过期的标识可以使用。 */
  canAttach(transferId: string, hostWebContentsId: number): boolean {
    const record = this.current(transferId);
    return (
      record?.hostWebContentsId === hostWebContentsId && record.guestWebContentsId === undefined
    );
  }

  /**
   * Chromium 不把链接的 rel 传给 setWindowOpenHandler，可信 preload 在默认点击前补充
   * 这个只会禁止复制的标记。按来源 guest 和完整目标匹配，避免影响别的页面或后续点击。
   */
  markOpenerExcluded(sourceId: number, frameUrl: string, targetUrl: string): string | undefined {
    const origin = httpOrigin(frameUrl);
    if (!origin || origin !== httpOrigin(targetUrl)) return undefined;
    const policyId = randomUUID();
    const timer = setTimeout(() => this.clearOpenerExclusion(policyId, sourceId), 1_000);
    timer.unref();
    this.openerExclusions.set(policyId, { sourceId, targetUrl, timer });
    return policyId;
  }

  clearOpenerExclusion(policyId: string, sourceId: number): void {
    const record = this.openerExclusions.get(policyId);
    if (!record || record.sourceId !== sourceId) return;
    clearTimeout(record.timer);
    this.openerExclusions.delete(policyId);
  }

  private takeOpenerExclusion(sourceId: number, targetUrl: string): boolean {
    for (const [policyId, record] of this.openerExclusions) {
      if (record.sourceId !== sourceId || record.targetUrl !== targetUrl) continue;
      this.clearOpenerExclusion(policyId, sourceId);
      return true;
    }
    return false;
  }

  bindGuest(transferId: string, hostWebContentsId: number, guest: WebContents): boolean {
    if (!this.canAttach(transferId, hostWebContentsId)) return false;
    const record = this.pending.get(transferId)!;
    record.guestWebContentsId = guest.id;
    guest.once("destroyed", () => this.release(transferId));
    return true;
  }

  /** about:blank 与其它来源不会消耗副本，实际同源文档可以在页面脚本前领取。 */
  consume(
    transferId: string,
    guestWebContentsId: number,
    frameUrl: string,
  ): PopupSessionStorageSeed | undefined {
    const record = this.current(transferId);
    if (
      !record ||
      record.guestWebContentsId !== guestWebContentsId ||
      httpOrigin(frameUrl) !== record.seed.origin
    ) {
      return undefined;
    }
    const seed = record.seed;
    this.release(transferId);
    return seed;
  }

  releaseHost(hostWebContentsId: number): void {
    for (const [transferId, record] of this.pending) {
      if (record.hostWebContentsId === hostWebContentsId) this.release(transferId);
    }
  }

  private current(transferId: string): PendingPopupStorage | undefined {
    const record = this.pending.get(transferId);
    if (record && record.expiresAt <= Date.now()) {
      this.release(transferId);
      return undefined;
    }
    return record;
  }

  private release(transferId: string): void {
    const record = this.pending.get(transferId);
    if (!record) return;
    clearTimeout(record.timer);
    this.pending.delete(transferId);
  }
}

/** 窗口创建和可信 preload 共享同一所有者，避免各窗口维护无法核对的多份副本。 */
export const embeddedBrowserPopupSessionStorage = new EmbeddedBrowserPopupSessionStorage();
