import {
  ProviderConfigService,
  type ProviderConfigLayerSnapshot,
  type ProviderConfigLayerUpdate,
} from "@tcode/provider";
import { NodeTCodeBuiltinProviderConfigSource } from "./tcode-builtin-provider-config-source.js";
import {
  EndpointScopedTCodeBuiltinSource,
  type EndpointScopedTCodeBuiltinSourceOptions,
} from "./endpoint-scoped-tcode-builtin-source.js";
import {
  TCodeBuiltinRemoteSynchronizer,
  type TCodeBuiltinRemoteSynchronizerOptions,
  type TCodeBuiltinRefreshResult,
} from "./tcode-builtin-remote-synchronizer.js";
import {
  NodePersonalProviderConfigRepository,
  type PersonalProviderConfigRecoveryEvent,
} from "./personal-provider-config-repository.js";

export interface NodeProviderConfigRuntimeOptions {
  readonly tcodeBuiltinFilePath: string;
  readonly tcodeBuiltinActiveFilePath?: string;
  readonly tcodeBuiltinRemote?: Omit<TCodeBuiltinRemoteSynchronizerOptions, "source">;
  readonly tcodeBuiltinEnvironment?: Omit<
    EndpointScopedTCodeBuiltinSourceOptions,
    "bundledFilePath"
  >;
  readonly onTCodeBuiltinRefreshError?: (error: unknown) => void;
  readonly onPersonalConfigRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly onPersonalConfigPollingError?: (error: unknown) => void;
  readonly personalFilePath: string;
  readonly personalPollingIntervalMs?: number | false;
  readonly importLegacy?: (
    tcodeBuiltin: ProviderConfigLayerSnapshot,
  ) => Promise<ProviderConfigLayerUpdate | null>;
  readonly watch?: boolean;
}

/** 组装一个 Node.js 进程内共享的 TCode Built-in/Personal Config 运行边界。 */
export class NodeProviderConfigRuntime {
  readonly configService: ProviderConfigService;
  readonly #tcodeBuiltinSource:
    | NodeTCodeBuiltinProviderConfigSource
    | EndpointScopedTCodeBuiltinSource;
  readonly #personalRepository: NodePersonalProviderConfigRepository;
  readonly #remoteSynchronizer?: TCodeBuiltinRemoteSynchronizer;
  readonly #onRemoteRefreshError?: (error: unknown) => void;
  #startPromise: Promise<void> | null = null;
  #disposed = false;
  readonly #checkListeners = new Set<() => Promise<void>>();
  #checkTimer: ReturnType<typeof setInterval> | null = null;
  #checkInFlight: Promise<void> | null = null;

  constructor(options: NodeProviderConfigRuntimeOptions) {
    this.#tcodeBuiltinSource = options.tcodeBuiltinEnvironment
      ? new EndpointScopedTCodeBuiltinSource({
          bundledFilePath: options.tcodeBuiltinFilePath,
          ...options.tcodeBuiltinEnvironment,
        })
      : new NodeTCodeBuiltinProviderConfigSource({
          bundledFilePath: options.tcodeBuiltinFilePath,
          activeFilePath: options.tcodeBuiltinActiveFilePath,
          watch: options.watch,
        });
    this.#remoteSynchronizer =
      options.tcodeBuiltinRemote &&
      this.#tcodeBuiltinSource instanceof NodeTCodeBuiltinProviderConfigSource
        ? new TCodeBuiltinRemoteSynchronizer({
            source: this.#tcodeBuiltinSource,
            ...options.tcodeBuiltinRemote,
          })
        : undefined;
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
    this.configService = new ProviderConfigService({
      tcodeBuiltinSource: this.#tcodeBuiltinSource,
      personalRepository: this.#personalRepository,
    });
  }

  resolveTCodeBuiltinActiveFilePath(): Promise<string> {
    return this.#tcodeBuiltinSource instanceof NodeTCodeBuiltinProviderConfigSource
      ? Promise.resolve(this.#tcodeBuiltinSource.activeFilePath)
      : this.#tcodeBuiltinSource.resolveActiveFilePath();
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
      if (
        this.#remoteSynchronizer ||
        this.#tcodeBuiltinSource instanceof EndpointScopedTCodeBuiltinSource ||
        this.#checkListeners.size > 0
      ) {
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

  refreshTCodeBuiltin(options?: { readonly force?: boolean }): Promise<TCodeBuiltinRefreshResult> {
    if (this.#disposed) return Promise.resolve("disposed");
    if (this.#tcodeBuiltinSource instanceof EndpointScopedTCodeBuiltinSource) {
      return this.#tcodeBuiltinSource.refresh(options);
    }
    return this.#remoteSynchronizer?.refresh(options) ?? Promise.resolve("skipped");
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
    this.#remoteSynchronizer?.dispose();
    this.configService.dispose();
    this.#personalRepository.dispose();
    this.#tcodeBuiltinSource.dispose();
  }
}

export function createNodeProviderConfigRuntime(
  options: NodeProviderConfigRuntimeOptions,
): NodeProviderConfigRuntime {
  return new NodeProviderConfigRuntime(options);
}
