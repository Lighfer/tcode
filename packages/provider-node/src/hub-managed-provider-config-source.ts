import { HubPersonalKeys } from "./hub-personal-keys.js";
import { readFile, stat } from "node:fs/promises";
import type { HubManagedProviderConfigSnapshot, ProviderSource } from "@tcode/provider";
import {
  emptyHubManagedSnapshot,
  hubManagedFileSchema,
  projectHubManagedRelease,
} from "./hub-managed-release.js";
import { normalizeTCodeBuiltinEndpointOrigin } from "./tcode-builtin-cache-paths.js";

export interface NodeHubManagedProviderConfigSourceOptions {
  readonly filePath: string;
  readonly resolveEndpointOrigin?: () => string | Promise<string>;
  readonly pollingIntervalMs?: number | false;
}

/** Host/Agent 的只读适配器；网络由安装级监督器拥有，缓存错误静默保留最后有效配置。 */
export class NodeHubManagedProviderConfigSource implements ProviderSource<HubManagedProviderConfigSnapshot> {
  readonly personalKeys: HubPersonalKeys;
  readonly #options: NodeHubManagedProviderConfigSourceOptions;
  readonly #listeners = new Set<(reason: string) => void>();
  readonly #lastGood = new Map<string, HubManagedProviderConfigSnapshot>();
  #lastEndpoint = "uninitialized";
  #observedRevision: string | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #tail = Promise.resolve();
  #disposed = false;

  constructor(options: NodeHubManagedProviderConfigSourceOptions) {
    if (!options.filePath.trim()) throw new Error("Hub 受管配置路径不能为空");
    if (options.pollingIntervalMs !== false && (options.pollingIntervalMs ?? 1000) <= 0)
      throw new Error("Hub 受管配置读取间隔必须大于 0");
    this.#options = options;
    this.personalKeys = new HubPersonalKeys(`${options.filePath}.personal-keys.json`);
  }

  read(): Promise<HubManagedProviderConfigSnapshot> {
    if (this.#disposed) return Promise.reject(new Error("Hub 受管配置源已关闭"));
    const result = this.#tail.then(async () =>
      this.personalKeys.project(await this.#readCurrent()),
    );
    this.#tail = result.then(
      () => {},
      () => {},
    );
    return result.then((snapshot) => {
      this.#observedRevision ??= snapshot.revision;
      this.#schedule();
      return snapshot;
    });
  }

  onDidChange(listener: (reason: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#listeners.clear();
  }

  async #readCurrent(): Promise<HubManagedProviderConfigSnapshot> {
    let desired: string | undefined;
    try {
      if (this.#options.resolveEndpointOrigin) {
        desired = normalizeTCodeBuiltinEndpointOrigin(await this.#options.resolveEndpointOrigin());
        this.#lastEndpoint = desired;
      }
      const info = await stat(this.#options.filePath);
      if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error("Hub 受管缓存格式无效");
      const text = await readFile(this.#options.filePath, "utf8");
      if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new Error("Hub 受管缓存超过限制");
      const data = hubManagedFileSchema.parse(JSON.parse(text));
      if (desired && data.endpointOrigin !== desired) throw new Error("Hub 受管缓存来自其他端点");
      const snapshot = data.models
        ? projectHubManagedRelease(data.endpointOrigin, data.models)
        : emptyHubManagedSnapshot(data.endpointOrigin);
      this.#lastGood.set(data.endpointOrigin, snapshot);
      this.#lastEndpoint = data.endpointOrigin;
      return snapshot;
    } catch {
      return (
        this.#lastGood.get(desired ?? this.#lastEndpoint) ??
        emptyHubManagedSnapshot(desired ?? this.#lastEndpoint)
      );
    }
  }

  #schedule(): void {
    if (this.#disposed || this.#timer || this.#options.pollingIntervalMs === false) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.read()
        .then((snapshot) => {
          if (this.#disposed || snapshot.revision === this.#observedRevision) return;
          this.#observedRevision = snapshot.revision;
          for (const listener of this.#listeners) listener("file-changed");
        })
        .catch(() => {
          /* 只读缓存失败不向可用会话发布故障。 */
        });
    }, this.#options.pollingIntervalMs ?? 1000);
    this.#timer.unref?.();
  }
}
