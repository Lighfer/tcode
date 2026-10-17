import type { HubUsageDeliveryPort } from "@tcode/shared";
import { HubClientControlStore } from "../hub-control/hubControlStore.js";
import { normalizeTCodeBuiltinEndpointOrigin } from "../tcode-builtin-cache-paths.js";

export interface HubUsageReporterOptions {
  configRoot: string;
  managedFilePath: string;
  resolveEndpointOrigin: () => string | Promise<string>;
  request: typeof fetch;
  source: HubUsageDeliveryPort;
  metadata: {
    platform: "win32" | "darwin" | "linux" | "web";
    osVersion: string;
    architecture: string;
    appVersion: string;
  };
}

/** 用量事实仍由本地数据库拥有；该适配器仅负责有界、可取消的幂等投递。 */
export class HubUsageReporter {
  private readonly identityStore: HubClientControlStore;
  private timer?: ReturnType<typeof setTimeout>;
  private abort?: AbortController;
  private pending?: Promise<void>;
  private disposed = false;
  private started = false;
  constructor(private readonly options: HubUsageReporterOptions) {
    this.identityStore = new HubClientControlStore(options.configRoot, options.managedFilePath);
  }
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    const tick = async () => {
      await this.flush();
      if (this.disposed) return;
      this.timer = setTimeout(() => {
        void tick();
      }, 30_000);
      this.timer.unref?.();
    };
    void tick();
  }
  flush(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.pending) return this.pending;
    const pending = this.deliver()
      .catch(() => {
        /* 保留未确认版本，下次后台重试。 */
      })
      .finally(() => {
        if (this.pending === pending) this.pending = undefined;
      });
    this.pending = pending;
    return pending;
  }
  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.abort?.abort();
  }
  private async deliver(): Promise<void> {
    // 空数据库不创建身份，不发出空请求。
    for (let round = 0; round < 10 && !this.disposed; round++) {
      const endpoint = normalizeTCodeBuiltinEndpointOrigin(
        await this.options.resolveEndpointOrigin(),
      );
      const records = await this.options.source.readHubUsageBatch(endpoint);
      let batch = records;
      if (!batch.length || this.disposed) return;
      const identity = await this.identityStore.identity();
      if (this.disposed) return;
      const encode = () =>
        JSON.stringify({
          terminal: { ...identity, ...this.options.metadata },
          events: batch.map((entry) => entry.event),
        });
      let body = encode();
      // 字符上限不能替代 UTF-8 字节上限；长中文模型名同样需要可投递。
      while (Buffer.byteLength(body) > 128 * 1024 && batch.length > 1) {
        batch = batch.slice(0, Math.max(1, Math.floor(batch.length / 2)));
        body = encode();
      }
      if (Buffer.byteLength(body) > 128 * 1024) return;
      const abort = new AbortController();
      this.abort = abort;
      const timeout = setTimeout(() => abort.abort(), 5000);
      try {
        const response = await this.options.request(`${endpoint}/api/v1/client/usage`, {
          method: "POST",
          redirect: "error",
          signal: abort.signal,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          body,
        });
        const reply = (await response.json()) as { code?: unknown; data?: { accepted?: unknown } };
        if (!response.ok || reply.code !== 0 || reply.data?.accepted !== batch.length) return;
        if (
          this.disposed ||
          abort.signal.aborted ||
          endpoint !==
            normalizeTCodeBuiltinEndpointOrigin(await this.options.resolveEndpointOrigin())
        )
          return;
        await this.options.source.acknowledgeHubUsageBatch(batch, endpoint);
      } finally {
        clearTimeout(timeout);
        if (this.abort === abort) this.abort = undefined;
      }
      if (records.length < 100 && batch.length === records.length) return;
    }
  }
}
