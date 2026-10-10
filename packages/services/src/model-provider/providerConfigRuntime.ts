import { join } from "node:path";
import {
  NodeProviderConfigRuntime,
  PERSONAL_PROVIDER_CONFIG_FILE_NAME,
  HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME,
  type PersonalProviderConfigRecoveryEvent,
  type NodeProviderConfigRuntimeOptions,
} from "@tcode/provider-node";
import type { ModelProviderConfig } from "./legacyModelProviderSerialized.js";
import { getAppConfigDir } from "../paths.js";
import { importLegacyPersonalProviderConfig } from "./legacyPersonalProviderConfigImporter.js";

export interface ProviderConfigRuntimeOptions {
  readonly tcodeBuiltinFilePath: string;
  readonly onTCodeBuiltinRefreshError?: (error: unknown) => void;
  readonly onPersonalConfigRecovery?: (event: PersonalProviderConfigRecoveryEvent) => void;
  readonly onPersonalConfigPollingError?: (error: unknown) => void;
  readonly personalFilePath?: string;
  readonly hubManagedFilePath?: string;
  readonly hubManagedResolveEndpointOrigin?: NodeProviderConfigRuntimeOptions["hubManagedResolveEndpointOrigin"];
  readonly personalPollingIntervalMs?: number | false;
  readonly readLegacyProviders?: () => Promise<readonly ModelProviderConfig[]>;
  readonly watch?: boolean;
}

/**
 * Services 装配层：提供 App 配置目录和已发布旧配置的一次性迁移入口。
 * 配置迁移保留 TCode 用户的供应商数据，文件运行时由 @tcode/provider-node 唯一实现。
 */
export class ProviderConfigRuntime {
  readonly configService: NodeProviderConfigRuntime["configService"];
  readonly #runtime: NodeProviderConfigRuntime;

  constructor(options: ProviderConfigRuntimeOptions) {
    const runtimeOptions: NodeProviderConfigRuntimeOptions = {
      tcodeBuiltinFilePath: options.tcodeBuiltinFilePath,
      onTCodeBuiltinRefreshError: options.onTCodeBuiltinRefreshError,
      onPersonalConfigRecovery: options.onPersonalConfigRecovery,
      onPersonalConfigPollingError: options.onPersonalConfigPollingError,
      personalFilePath:
        options.personalFilePath ?? join(getAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
      hubManagedFilePath:
        options.hubManagedFilePath ??
        join(getAppConfigDir(), HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME),
      hubManagedResolveEndpointOrigin: options.hubManagedResolveEndpointOrigin,
      personalPollingIntervalMs: options.personalPollingIntervalMs,
      watch: options.watch,
      ...(options.readLegacyProviders
        ? {
            importLegacy: async () =>
              importLegacyPersonalProviderConfig({
                legacyProviders: await options.readLegacyProviders!(),
              }),
          }
        : {}),
    };
    this.#runtime = new NodeProviderConfigRuntime(runtimeOptions);
    this.configService = this.#runtime.configService;
  }

  start(): Promise<void> {
    return this.#runtime.start();
  }

  getHubPersonalKeyStatus(providerId: string) {
    return this.#runtime.getHubPersonalKeyStatus(providerId);
  }

  saveHubPersonalKey(providerId: string, key: string | null) {
    return this.#runtime.saveHubPersonalKey(providerId, key);
  }

  get personalRepository(): NodeProviderConfigRuntime["personalRepository"] {
    return this.#runtime.personalRepository;
  }

  resolveTCodeBuiltinActiveFilePath(): Promise<string> {
    return this.#runtime.resolveTCodeBuiltinActiveFilePath();
  }

  refreshTCodeBuiltin(options?: { readonly force?: boolean }) {
    return this.#runtime.refreshTCodeBuiltin(options);
  }

  onDidCheckTCodeBuiltin(listener: () => Promise<void>): () => void {
    return this.#runtime.onDidCheckTCodeBuiltin(listener);
  }

  dispose(): void {
    this.#runtime.dispose();
  }
}

export function createProviderConfigRuntime(
  options: ProviderConfigRuntimeOptions,
): ProviderConfigRuntime {
  return new ProviderConfigRuntime(options);
}
