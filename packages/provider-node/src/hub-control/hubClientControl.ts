import { applyHubControlReply } from "./hubControlApply.js";
import { normalizeTCodeBuiltinEndpointOrigin } from "../tcode-builtin-cache-paths.js";
import type { HubMessageInboxEntry } from "@tcode/shared";
import { acquireFileLock } from "@tcode/shared/node";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { HubClientControlStore } from "./hubControlStore.js";
import {
  abortableHubOperation,
  readHubControlReply,
  type HubControlCache,
} from "./hubControlProtocol.js";

export interface HubClientControlOptions {
  readonly configRoot: string;
  readonly managedFilePath: string;
  readonly resolveEndpointOrigin: () => string | Promise<string>;
  readonly request: typeof fetch;
  readonly metadata: {
    readonly platform: "win32" | "darwin" | "linux" | "web";
    readonly osVersion: string;
    readonly architecture: string;
    readonly appVersion: string;
  };
  readonly presentMessage?: (message: HubMessageInboxEntry) => void | Promise<void>;
  readonly longPollWaitMs?: number;
}

export type HubControlSyncResult = "updated" | "unchanged" | "skipped";

/** 单安装控制所有者；网络旁路、短事务和文件源投影均不进入会话 admission。 */
export class HubClientControlSupervisor {
  readonly #options: HubClientControlOptions;
  readonly #store: HubClientControlStore;
  readonly #listeners = new Set<() => void>();
  #identity: { id: string; credential: string } | null = null;
  #state: HubControlCache | null = null;
  #ready: Promise<void> | null = null;
  #inFlight: Promise<HubControlSyncResult> | null = null;
  #writeTail = Promise.resolve();
  #abort: AbortController | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running = false;
  #disposed = false;
  #releaseOwnership: (() => Promise<void>) | null = null;
  #ownership: Promise<boolean> | null = null;
  #disposing: Promise<void> | null = null;

  constructor(options: HubClientControlOptions) {
    if (
      options.longPollWaitMs !== undefined &&
      (!Number.isInteger(options.longPollWaitMs) ||
        options.longPollWaitMs < 0 ||
        options.longPollWaitMs > 10_000)
    )
      throw new Error("Hub 控制等待时间必须在 0 到 10000 毫秒内");
    this.#options = options;
    this.#store = new HubClientControlStore(options.configRoot, options.managedFilePath);
  }

  start(): void {
    if (this.#running || this.#disposed) return;
    this.#running = true;
    void this.#tick();
  }

  syncNow(): Promise<HubControlSyncResult> {
    if (this.#disposed) return Promise.resolve("skipped");
    if (this.#inFlight) return this.#inFlight;
    const sync = this.#sync()
      .catch(() => "skipped" as const)
      .finally(() => {
        if (this.#inFlight === sync) this.#inFlight = null;
      });
    this.#inFlight = sync;
    return sync;
  }

  async getInbox(): Promise<readonly HubMessageInboxEntry[]> {
    try {
      await this.#ensureReady();
    } catch {
      return [];
    }
    return [...(this.#state?.messages ?? [])]
      .sort((left, right) => right.sequence - left.sequence)
      .map(publicMessage);
  }

  async markRead(id: string): Promise<void> {
    await this.#ensureReady();
    await this.#mutate(async () => {
      const state = this.#state;
      if (!state) return;
      const message = state.messages.find((item) => item.id === id);
      if (!message || message.readAt !== null) return;
      const next = {
        ...state,
        messages: state.messages.map((item) =>
          item === message ? { ...item, readAt: Date.now() } : item,
        ),
      };
      await this.#store.writeEndpoint(next);
      this.#state = next;
      this.#emit();
    });
  }

  onDidChangeInbox(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  getEndpointOrigin(): Promise<string> {
    return this.#endpoint();
  }

  dispose(): void {
    this.#disposed = true;
    this.#running = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#abort?.abort();
    this.#listeners.clear();
    if (!this.#disposing)
      this.#disposing = (async () => {
        await this.#ownership;
        await this.#inFlight;
        await this.#writeTail;
        const release = this.#releaseOwnership;
        this.#releaseOwnership = null;
        if (release) await release().catch(() => {});
      })();
  }

  async disposeAndWait(): Promise<void> {
    this.dispose();
    await this.#disposing;
  }

  async #ensureReady(): Promise<void> {
    if (this.#ready) return this.#ready;
    const ready = (async () => {
      const endpoint = await this.#endpoint();
      this.#identity = await this.#store.identity();
      await this.#selectEndpoint(endpoint);
    })();
    this.#ready = ready;
    try {
      await ready;
    } catch (error) {
      if (this.#ready === ready) this.#ready = null;
      throw error;
    }
  }

  async #selectEndpoint(endpointOrigin: string): Promise<void> {
    if (this.#state?.endpointOrigin === endpointOrigin) return;
    await this.#mutate(async () => {
      const cache = await this.#store.readEndpoint(endpointOrigin);
      if (this.#disposed) return;
      if (this.#releaseOwnership) await this.#store.publishModels(endpointOrigin, cache.models);
      this.#state = cache;
      this.#emit();
    });
  }

  async #sync(): Promise<HubControlSyncResult> {
    if (!(await this.#acquireOwnership())) return "skipped";
    await this.#ensureReady();
    const endpointOrigin = await this.#endpoint();
    await this.#selectEndpoint(endpointOrigin);
    const state = this.#state;
    const identity = this.#identity;
    if (!state || !identity || this.#disposed) return "skipped";
    const acknowledgedMessageIds = state.messages
      .filter((message) => !message.acknowledged)
      .slice(0, 100)
      .map((message) => message.id);
    // 旧缓存相同revision可能只含图片字段；新参数首次接纳前必须请求完整快照。
    const modelVersion =
      state.models && state.modelCapabilities === "model-parameters-v1"
        ? { instanceId: state.models.instanceId, revision: state.models.revision }
        : null;
    const waitMs =
      modelVersion && !acknowledgedMessageIds.length ? (this.#options.longPollWaitMs ?? 10_000) : 0;
    const abort = new AbortController();
    this.#abort = abort;
    const timer = setTimeout(() => abort.abort(), waitMs ? 13_000 : 3_000);
    try {
      const response = await abortableHubOperation(
        this.#options.request(`${endpointOrigin}/api/v1/client/control/sync`, {
          method: "POST",
          redirect: "error",
          signal: abort.signal,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "X-TCode-Model-Capabilities": "image-count-limit-v1",
            "X-TCode-Model-Parameters": "model-parameters-v1",
          },
          body: JSON.stringify({
            terminal: { ...identity, ...this.#options.metadata, modelVersion },
            acknowledgedMessageIds,
            waitMs,
          }),
        }),
        abort.signal,
      );
      const reply = await readHubControlReply(response, abort.signal);
      // 端点切换后的旧响应不写当前缓存；下一轮读取新端点缓存，不借超时恢复身份。
      if (this.#disposed || abort.signal.aborted || (await this.#endpoint()) !== endpointOrigin)
        return "skipped";
      if (reply.terminalId !== identity.id) throw new Error("Hub 控制响应终端身份不一致");
      let changed = false;
      await this.#mutate(async () => {
        if (this.#state?.endpointOrigin !== endpointOrigin || this.#disposed) return;
        const next = applyHubControlReply(this.#state, reply, acknowledgedMessageIds);
        changed = JSON.stringify(next) !== JSON.stringify(this.#state);
        if (changed) await this.#store.writeEndpoint(next);
        if (reply.models) await this.#store.publishModels(endpointOrigin, next.models);
        this.#state = next;
        if (changed) this.#emit();
      });
      await this.#presentMessages(reply.serverTime);
      return changed ? "updated" : "unchanged";
    } finally {
      clearTimeout(timer);
      if (this.#abort === abort) this.#abort = null;
    }
  }

  async #presentMessages(serverTime: number): Promise<void> {
    if (!this.#options.presentMessage || this.#disposed) return;
    const candidates =
      this.#state?.messages.filter(
        (message) => message.presentedAt === null && message.expiresAt > serverTime,
      ) ?? [];
    for (const candidate of candidates) {
      let presented: HubMessageInboxEntry | undefined;
      await this.#mutate(async () => {
        const state = this.#state;
        const message = state?.messages.find(
          (item) => item.id === candidate.id && item.presentedAt === null,
        );
        if (!state || !message || this.#disposed) return;
        const nextMessage = { ...message, presentedAt: Date.now() };
        const next = {
          ...state,
          messages: state.messages.map((item) => (item === message ? nextMessage : item)),
        };
        // 呈现事实先落盘，多窗口或重启不能再弹同一条；通知失败后正文仍能从收件箱读取。
        await this.#store.writeEndpoint(next);
        this.#state = next;
        presented = publicMessage(nextMessage);
        this.#emit();
      });
      if (presented) {
        try {
          await this.#options.presentMessage(presented);
        } catch {
          /* 平台通知失败不丢收件箱，也不影响会话。 */
        }
      }
    }
  }

  #endpoint(): Promise<string> {
    return Promise.resolve(this.#options.resolveEndpointOrigin()).then(
      normalizeTCodeBuiltinEndpointOrigin,
    );
  }

  #acquireOwnership(): Promise<boolean> {
    if (this.#releaseOwnership) return Promise.resolve(true);
    if (this.#ownership) return this.#ownership;
    const pending = (async () => {
      const root = join(this.#options.configRoot, "hub-control");
      await mkdir(root, { recursive: true });
      // 活进程锁不能按年龄回收，独立 CLI 与已有安装只允许一个同步写入者。
      const release = await acquireFileLock(join(root, "control-owner"), [50], 5000, 250);
      if (this.#disposed) {
        await release();
        return false;
      }
      this.#releaseOwnership = release;
      return true;
    })()
      .catch(() => false)
      .finally(() => {
        if (this.#ownership === pending) this.#ownership = null;
      });
    this.#ownership = pending;
    return pending;
  }

  #mutate(action: () => Promise<void>): Promise<void> {
    const result = this.#writeTail.then(action);
    this.#writeTail = result.catch(() => {});
    return result;
  }

  async #tick(): Promise<void> {
    const result = await this.syncNow();
    if (!this.#running || this.#disposed) return;
    this.#timer = setTimeout(
      () => {
        this.#timer = null;
        void this.#tick();
      },
      result === "skipped" ? 10_000 : 250,
    );
    this.#timer.unref?.();
  }

  #emit(): void {
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch {
        /* 观察者不能改变已提交事实。 */
      }
    }
  }
}

function publicMessage({
  acknowledged: _acknowledged,
  ...message
}: HubControlCache["messages"][number]): HubMessageInboxEntry {
  return Object.freeze({ ...message });
}
