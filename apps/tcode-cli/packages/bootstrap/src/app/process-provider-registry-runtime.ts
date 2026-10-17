import {
  AccountProviderService,
  FailClosedAccountProviderConfigSource,
  parseAccountProviderConfigMap,
  type AccountProviderConfigSnapshot,
  type AccountProviderStates,
} from "@tcode/provider";
import {
  isBuiltinModelProviderId,
  resolveRuntimeTCodeEndpointOrigin,
  TCODE_VERSION,
} from "@tcode/shared";
import { dirname, join } from "node:path";
import { release } from "node:os";
import {
  NodeModelSelectionConfigRepository,
  NodeProviderRegistryRuntime,
  resolveNodeProviderRuntimePaths,
  TCODE_HUB_MANAGED_PROVIDER_CONFIG_FILE_ENV,
  HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME,
  HubClientControlSupervisor,
} from "@tcode/provider-node";
import {
  createSharedTCodeCredentialStore,
  type SharedTCodeCredentialStore,
} from "@tcode/adapters/auth";
import { readLegacyCliPersonalProviderConfig } from "./legacy-cli-personal-provider-config-importer.js";
import {
  createStandaloneProviderRuntimeHeadersPort,
  readStandaloneAccountProviderConfigSnapshot,
} from "./standalone-account-provider-runtime.js";

export interface ProcessProviderRegistryRuntimeOptions {
  /** Standalone Prompt CLI / TUI 自己拥有账号凭据与旧配置的一次性导入。 */
  readonly standalone?: {
    readonly credentialStore?: SharedTCodeCredentialStore;
    readonly legacyCliUserConfigFilePath?: string;
    readonly onAccountInitializationError?: (error: unknown) => void;
    readonly request?: typeof fetch;
  };
}

export async function startProcessProviderRegistryRuntime(
  env: Readonly<Record<string, string | undefined>>,
  options: ProcessProviderRegistryRuntimeOptions = {},
) {
  const paths = resolveNodeProviderRuntimePaths(env);
  if (!paths) {
    throw new Error("缺少进程 Provider Registry 的 TCode Built-in / Personal Config 路径");
  }

  let managedAccount: FailClosedAccountProviderConfigSource | undefined;
  const credentialStore = options.standalone
    ? (options.standalone.credentialStore ?? createSharedTCodeCredentialStore({ env: { ...env } }))
    : undefined;
  let standaloneAccount: AccountProviderService | undefined;
  const bundledFile = paths.tcodeBuiltinBundledFilePath;
  const hubManagedFilePath =
    paths.hubManagedFilePath ??
    join(dirname(paths.personalFilePath), HUB_MANAGED_PROVIDER_CONFIG_FILE_NAME);
  // 继承 Host 路径的 Agent 仅消费文件；独立 CLI 通过同一个 Node 适配器持有控制所有者。
  const hubControl =
    options.standalone && !env[TCODE_HUB_MANAGED_PROVIDER_CONFIG_FILE_ENV]?.trim()
      ? new HubClientControlSupervisor({
          configRoot: dirname(paths.personalFilePath),
          managedFilePath: hubManagedFilePath,
          resolveEndpointOrigin: () => resolveRuntimeTCodeEndpointOrigin(env),
          request: options.standalone.request ?? globalThis.fetch,
          metadata: {
            platform:
              process.platform === "win32" || process.platform === "darwin"
                ? process.platform
                : "linux",
            osVersion: release().slice(0, 64),
            architecture: process.arch,
            appVersion: (env["TCODE_APP_VERSION"] ?? TCODE_VERSION).slice(0, 64),
          },
          presentMessage: (message) => {
            process.stderr.write(`Hub 消息：${message.title}\n${message.body}\n`);
          },
        })
      : undefined;
  const runtime = new NodeProviderRegistryRuntime({
    ...paths,
    hubManagedFilePath,
    ...(bundledFile
      ? {
          tcodeBuiltinFilePath: bundledFile,
        }
      : {}),
    createAccountSource(configService) {
      // 官方账号协议已下线，受管 Agent 的空投影只绑定本进程目录，不等待 Host 信封。
      managedAccount = new FailClosedAccountProviderConfigSource(configService);
      return managedAccount;
    },
    ...(credentialStore
      ? {
          createAccountSource(configService) {
            standaloneAccount = new AccountProviderService({
              configSource: configService,
              async resolve({ configRevision, configuredProviders }) {
                // 使用本轮捕获的 Built-in，而不是异步读另一份文件后仅贴上新 revision。
                const snapshot = await readStandaloneAccountProviderConfigSnapshot(
                  credentialStore,
                  env,
                  {
                    revision: configRevision,
                    providers: configuredProviders,
                  },
                );
                return {
                  providers: snapshot.providers,
                  states: snapshot.states ?? {},
                };
              },
            });
            standaloneAccount.onDidRefreshError(({ error }) => {
              try {
                options.standalone?.onAccountInitializationError?.(error);
              } catch {
                /* 观测回调不能改变账号事实。 */
              }
            });
            return standaloneAccount;
          },
        }
      : {}),
    ...(options.standalone
      ? {
          importLegacy: () =>
            readLegacyCliPersonalProviderConfig(
              options.standalone?.legacyCliUserConfigFilePath
                ? { filePath: options.standalone.legacyCliUserConfigFilePath }
                : {},
            ),
        }
      : {}),
  });
  const disposeRecovery = standaloneAccount
    ? runtime.onDidCheckTCodeBuiltin(async () => {
        const [config, account] = await Promise.all([
          runtime.configService.read(),
          standaloneAccount!.read(),
        ]);
        if (config.tcodeBuiltinRevision !== account.basedOnTCodeBuiltinRevision)
          await standaloneAccount!.refresh("builtin-account-recovery");
      })
    : undefined;
  // 复用 AccountService 的串行、过期结果丢弃机制，凭据变化与 Built-in 变化不能各自发布。
  const standaloneHeaders = credentialStore
    ? createStandaloneProviderRuntimeHeadersPort(credentialStore, env)
    : undefined;
  const disposeCredentialSubscription = credentialStore?.onDidChange?.(async () => {
    await standaloneAccount!.refresh("standalone-credentials-changed");
    await runtime.registryService.refresh("standalone-credentials-barrier");
  });
  try {
    hubControl?.start();
    await runtime.start();
    let snapshot = runtime.registryService.getSnapshot()!;
    const modelSelectionConfigRepository = new NodeModelSelectionConfigRepository({
      personalRepository: runtime.personalRepository,
    });
    try {
      const configuredDefaultModelSelection = await modelSelectionConfigRepository.read();
      if (
        hubControl &&
        configuredDefaultModelSelection?.providerId.startsWith("hub:") &&
        (!snapshot.config.hubManaged ||
          snapshot.config.hubManaged.revision.startsWith("hub-empty:"))
      ) {
        // 冷启动时控制同步与 Registry 读取并行，过早绑定会丢失已保存的 Hub 模型选择。
        // 只等待缺失快照的首轮同步；有缓存、个人模型和受 Host 管理的 Agent 不等待网络。
        await hubControl.syncNow();
        await runtime.registryService.refresh("standalone-initial-hub-model");
        snapshot = runtime.registryService.getSnapshot()!;
      }
      return Object.freeze({
        accountSource: standaloneAccount ?? managedAccount!,
        async syncAccountProviderConfig(_next: AccountProviderConfigSnapshot): Promise<boolean> {
          throw new Error("官方账号配置更新已下线");
        },
        dispose() {
          hubControl?.dispose();
          disposeCredentialSubscription?.();
          disposeRecovery?.();
          standaloneAccount?.dispose();
          modelSelectionConfigRepository.dispose();
          runtime.dispose();
        },
        ...(credentialStore
          ? {
              providerRuntimeHeadersPort: standaloneHeaders!,
            }
          : {}),
        runtime,
        snapshot,
        modelSelectionConfigRepository,
        configuredDefaultModelSelection,
      });
    } catch (error) {
      disposeCredentialSubscription?.();
      modelSelectionConfigRepository.dispose();
      throw error;
    }
  } catch (error) {
    hubControl?.dispose();
    disposeCredentialSubscription?.();
    disposeRecovery?.();
    standaloneAccount?.dispose();
    runtime.dispose();
    throw error;
  }
}

/** 把协议信封解析为进程 Registry 使用的第三层 Account Config Overlay。 */
export function parseProcessAccountProviderConfigSnapshot(input: {
  readonly revision: string;
  readonly basedOnTCodeBuiltinRevision: string;
  readonly providers: unknown;
  readonly states?: AccountProviderStates;
}): AccountProviderConfigSnapshot {
  const revision = input.revision.trim();
  if (!revision) throw new Error("Account Config revision 不能为空");
  const basedOnTCodeBuiltinRevision = input.basedOnTCodeBuiltinRevision.trim();
  if (!basedOnTCodeBuiltinRevision) {
    throw new Error("Account Config Built-in revision 不能为空");
  }
  const providers = parseAccountProviderConfigMap(input.providers);
  for (const [providerId, provider] of providers.entries()) {
    // 仅约束托管 Worker 的普通账号信封；独立 CLI、API 和闲时不需要 current。
    if (
      isBuiltinModelProviderId(providerId) &&
      provider.access?.type === "zhipu-account" &&
      provider.access.entitled &&
      typeof input.states?.[providerId]?.current !== "boolean"
    ) {
      throw new Error(`Account State 缺少 current: ${providerId}`);
    }
  }
  return Object.freeze({
    revision,
    basedOnTCodeBuiltinRevision,
    providers,
    // 与 Overlay 属于同一快照；不能只更新 revision 却丢掉当前连接事实。
    ...(input.states ? { states: input.states } : {}),
  });
}
