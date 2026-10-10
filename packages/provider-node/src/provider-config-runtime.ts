import {
  ProviderConfigService,
  type ProviderConfigLayerSnapshot,
  type ProviderConfigLayerUpdate,
} from "@tcode/provider";
import { NodeTCodeBuiltinProviderConfigSource } from "./tcode-builtin-provider-config-source.js";
import {
  NodePersonalProviderConfigRepository,
  type PersonalProviderConfigRecoveryEvent,
} from "./personal-provider-config-repository.js";
import {
  NodeHubManagedProviderConfigSource,
  type NodeHubManagedProviderConfigSourceOptions,
} from "./hub-managed-provider-config-source.js";

export interface NodeProviderConfigRuntimeOptions {
  readonly tcodeBuiltinFilePath: string;
  readonly onTCodeBuiltinRefreshError?: (error: unknown) => void;
  readonly onPersonalConfigRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly onPersonalConfigPollingError?: (error: unknown) => void;
  readonly personalFilePath: string;
  readonly hubManagedFilePath?: string;
  readonly hubManagedResolveEndpointOrigin?: NodeHubManagedProviderConfigSourceOptions["resolveEndpointOrigin"];
  readonly hubManagedPollingIntervalMs?: number | false;
  readonly personalPollingIntervalMs?: number | false;
  readonly importLegacy?: (
    tcodeBuiltin: ProviderConfigLayerSnapshot,
  ) => Promise<ProviderConfigLayerUpdate | null>;
  readonly watch?: boolean;
}

/** 组装一个 Node.js 进程内共享的 TCode Built-in/Personal Config 运行边界。 */
export class NodeProviderConfigRuntime {
  readonly configService: ProviderConfigService;
  readonly #tcodeBuiltinSource: NodeTCodeBuiltinProviderConfigSource;
  readonly #personalRepository: NodePersonalProviderConfigRepository;
  readonly #hubManagedSource?: NodeHubManagedProviderConfigSource;
  readonly #onRemoteRefreshError?: (error: unknown) => void;
  #startPromise: Promise<void> | null = null;
  #disposed = false;
  readonly #checkListeners = new Set<() => Promise<void>>();
  #checkTimer: ReturnType<typeof setInterval> | null = null;
  #checkInFlight: Promise<void> | null = null;

  constructor(options: NodeProviderConfigRuntimeOptions) {
    // 模型目录已退役；只读随包基础规则，不再接受旧端点缓存或远端覆盖。
    this.#tcodeBuiltinSource = new NodeTCodeBuiltinProviderConfigSource({
      bundledFilePath: options.tcodeBuiltinFilePath,
      activeFilePath: options.tcodeBuiltinFilePath,
      bundledOnly: true,
      watch: options.watch,
    });
    this.#onRemoteRefreshError = options.onTCodeBuiltinRefreshError;
    this.#personalRepository = new NodePersonalProviderConfigRepository({
      filePath: options.personalFilePath,
      onRecovery: options.onPersonalConfigRecovery,
      onPollingError: options.onPersonalConfigPollingError,
      pollingIntervalMs: options.personalPollingIntervalMs,
      ...(options.importLegacy
        ? {
            importLegacy: async () => options.importLegacy!(await this.#tcodeBuiltinSource.read()),
          }
        : {}),
    });
    if (options.hubManagedFilePath)
      this.#hubManagedSource = new NodeHubManagedProviderConfigSource({
        filePath: options.hubManagedFilePath,
        resolveEndpointOrigin: options.hubManagedResolveEndpointOrigin,
        pollingIntervalMs: options.hubManagedPollingIntervalMs,
      });
    this.configService = new ProviderConfigService({
      tcodeBuiltinSource: this.#tcodeBuiltinSource,
      personalRepository: this.#personalRepository,
      hubManagedSource: this.#hubManagedSource,
    });
  }

  resolveTCodeBuiltinActiveFilePath(): Promise<string> {
    return Promise.resolve(this.#tcodeBuiltinSource.activeFilePath);
  }

  async getHubPersonalKeyStatus(providerId: string): Promise<{ configured: boolean }> {
    const source = this.#hubManagedSource;
    if (!source || !(await source.read()).providers.has(providerId))
      throw new Error("受管模型不存在");
    return { configured: Boolean((await source.personalKeys.read())[providerId]) };
  }

  async saveHubPersonalKey(providerId: string, key: string | null): Promise<void> {
    await this.getHubPersonalKeyStatus(providerId);
    await this.#hubManagedSource!.personalKeys.save(providerId, key);
    await this.configService.read();
  }

  get personalRepository(): import("@tcode/provider").PersonalProviderConfigRepository {
    return this.#personalRepository;
  }

  /** Environment 同一周期检查中恢复未对齐依赖，不被下载 TTL 或失败挡住。 */
  onDidCheckTCodeBuiltin(listener: () => Promise<void>): () => void {
    this.#checkListeners.add(listener);
    return () => this.#checkListeners.delete(listener);
  }

  start(): Promise<void> {
    if (this.#disposed) throw new Error("NodeProviderConfigRuntime 已 dispose");
    if (this.#startPromise) return this.#startPromise;
    const startPromise = this.configService.read().then(() => {
      if (this.#disposed) return;
      void this.#checkBackground();
      // Managed Worker 无下载配置也无恢复 owner，不建立周期任务。
      if (this.#checkListeners.size > 0) {
        this.#checkTimer = setInterval(() => {
          void this.#checkBackground();
        }, 60_000);
        this.#checkTimer.unref?.();
      }
    });
    this.#startPromise = startPromise;
    void startPromise.catch(() => {
      if (this.#startPromise === startPromise) this.#startPromise = null;
    });
    return startPromise;
  }

  refreshTCodeBuiltin(_options?: { readonly force?: boolean }): Promise<"disposed" | "skipped"> {
    return Promise.resolve(this.#disposed ? "disposed" : "skipped");
  }

  #checkBackground(): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    if (this.#checkInFlight) return this.#checkInFlight;
    const check = Promise.allSettled([
      this.refreshTCodeBuiltin(),
      ...[...this.#checkListeners].map((listener) => Promise.resolve().then(listener)),
    ])
      .then((results) => {
        if (this.#disposed) return;
        for (const result of results)
          if (result.status === "rejected") this.#onRemoteRefreshError?.(result.reason);
      })
      .finally(() => {
        if (this.#checkInFlight === check) this.#checkInFlight = null;
      });
    this.#checkInFlight = check;
    return check;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#checkTimer) clearInterval(this.#checkTimer);
    this.#checkTimer = null;
    this.#checkListeners.clear();
    this.configService.dispose();
    this.#personalRepository.dispose();
    this.#hubManagedSource?.dispose();
    this.#tcodeBuiltinSource.dispose();
  }
}

export function createNodeProviderConfigRuntime(
  options: NodeProviderConfigRuntimeOptions,
): NodeProviderConfigRuntime {
  return new NodeProviderConfigRuntime(options);
}
