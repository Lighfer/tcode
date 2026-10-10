import { ProviderConfigMap, ProviderTemplateMap, type ModelConfigRules } from "./config/index.js";
import type { AccountProviderStates } from "./account-provider-state.js";
import type { ModelSelection } from "@tcode/shared/model-selection";

export interface ProviderSource<TSnapshot> {
  read(): Promise<TSnapshot>;
  onDidChange(listener: (reason: string) => void): () => void;
}

export interface ProviderConfigSnapshot {
  readonly revision: string;
  readonly tcodeBuiltinRevision: string;
  readonly personalRevision: string;
  readonly tcodeBuiltinProviders: ProviderConfigMap;
  readonly tcodeBuiltinProviderTemplates: ProviderTemplateMap;
  readonly personalProviders: ProviderConfigMap;
  readonly tcodeBuiltinModelRules: ModelConfigRules;
  readonly personalModels: ModelConfigRules;
  readonly personalProviderOrder?: readonly string[];
  readonly hubManaged?: HubManagedProviderConfigSnapshot;
}

/** 独立受管事实投影；不携带网络、磁盘或窗口对象。 */
export interface HubManagedProviderConfigSnapshot {
  readonly revision: string;
  readonly providers: ProviderConfigMap;
  readonly models: ModelConfigRules;
  readonly providerOrder?: readonly string[];
  readonly defaultModelSelection?: ModelSelection;
}

export interface AccountProviderConfigSnapshot {
  readonly revision: string;
  readonly basedOnTCodeBuiltinRevision: string;
  readonly providers: ProviderConfigMap;
  readonly states?: AccountProviderStates;
}

/** 官方账号 overlay 已下线；空投影对齐 Built-in revision，不再合成 zhipu-account。 */
export function createFailClosedAccountProviderConfigSnapshot(
  config: ProviderConfigSnapshot,
): AccountProviderConfigSnapshot {
  return createAccountProviderConfigSnapshot(
    config.tcodeBuiltinRevision,
    ProviderConfigMap.empty(),
  );
}

/** 官方账号已下线；空投影始终由当前配置派生，不保存另一份启动版本。 */
export class FailClosedAccountProviderConfigSource implements ProviderSource<AccountProviderConfigSnapshot> {
  constructor(readonly configSource: ProviderSource<ProviderConfigSnapshot>) {}

  async read(): Promise<AccountProviderConfigSnapshot> {
    return createFailClosedAccountProviderConfigSnapshot(await this.configSource.read());
  }

  onDidChange(listener: (reason: string) => void): () => void {
    // 目录变化后必须重新派生版本，否则 Registry 的版本保护会一直保留旧模型集合。
    return this.configSource.onDidChange(listener);
  }
}

export function createAccountProviderConfigSnapshot(
  basedOnTCodeBuiltinRevision: string,
  providers: ProviderConfigMap,
  states?: AccountProviderStates,
): AccountProviderConfigSnapshot {
  return Object.freeze({
    revision: `account:${JSON.stringify([basedOnTCodeBuiltinRevision, providers.toJSON(), states])}`,
    basedOnTCodeBuiltinRevision,
    providers,
    ...(states ? { states } : {}),
  });
}

const EMPTY_ACCOUNT_PROVIDER_CONFIG_SNAPSHOT: AccountProviderConfigSnapshot = Object.freeze({
  revision: "empty-account-config-v1",
  basedOnTCodeBuiltinRevision: "uninitialized",
  providers: ProviderConfigMap.empty(),
});

/**
 * 由进程外围适配器更新的账号 Provider 可用范围。
 *
 * Source 只保存账号状态投影出的第三层 Provider Config Overlay。
 * models 是账号权益约束；Token、API Key、Header 与账号身份不得写入 Config。
 */
export class MutableAccountProviderConfigSource implements ProviderSource<AccountProviderConfigSnapshot> {
  readonly #listeners = new Set<(reason: string) => void>();
  #snapshot: AccountProviderConfigSnapshot = EMPTY_ACCOUNT_PROVIDER_CONFIG_SNAPSHOT;

  async read(): Promise<AccountProviderConfigSnapshot> {
    return this.#snapshot;
  }

  onDidChange(listener: (reason: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  replace(snapshot: AccountProviderConfigSnapshot, reason = "replace"): boolean {
    if (snapshot.revision === this.#snapshot.revision) return false;
    this.#snapshot = freezeAccountProviderConfigSnapshot(snapshot);
    for (const listener of this.#listeners) listener(reason);
    return true;
  }
}

function freezeAccountProviderConfigSnapshot(
  snapshot: AccountProviderConfigSnapshot,
): AccountProviderConfigSnapshot {
  return Object.freeze({
    revision: snapshot.revision,
    basedOnTCodeBuiltinRevision: snapshot.basedOnTCodeBuiltinRevision,
    providers: snapshot.providers,
    ...(snapshot.states ? { states: snapshot.states } : {}),
  });
}
