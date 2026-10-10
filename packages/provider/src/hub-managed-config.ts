import { ModelConfigRules, ProviderConfigMap } from "./config/index.js";
import type { HubManagedProviderConfigSnapshot } from "./sources.js";
import type { ProviderConfigLayerUpdate } from "./config-service.js";

/** 保留身份空间在删除后仍只读，防止迟到的个人写入复活 Hub 配置。 */
export function isHubManagedProviderId(providerId: string): boolean {
  return providerId.trim().startsWith("hub:");
}

export function assertPersonalProviderWritable(providerId: string): void {
  if (isHubManagedProviderId(providerId)) throw new Error("Hub 模型配置只读，请在 Hub 管理页修改");
}

/** 全量导入同样在事务提交之前检查，不能绕过逐字段的只读边界。 */
export function assertPersonalConfigWritable(config: ProviderConfigLayerUpdate): void {
  for (const providerId of config.providers.keys()) assertPersonalProviderWritable(providerId);
  for (const providerId of config.providerOrder ?? []) assertPersonalProviderWritable(providerId);
  for (const rule of config.models.rules()) {
    if ("providerId" in rule) assertPersonalProviderWritable(rule.providerId);
  }
}

export function omitHubManagedPersonalProviders(providers: ProviderConfigMap): ProviderConfigMap {
  return new ProviderConfigMap(
    providers.rules().filter((rule) => !isHubManagedProviderId(rule.providerId)),
  );
}

/** 受管模型仅合成目录与 Hub 规则，个人精确规则和通配规则均不能改写它。 */
export function resolveProviderModelRules(
  input: {
    readonly tcodeBuiltinModelRules: ModelConfigRules;
    readonly personalModels: ModelConfigRules;
    readonly hubManaged?: HubManagedProviderConfigSnapshot;
  },
  providerId: string,
): ModelConfigRules {
  return input.hubManaged?.providers.has(providerId)
    ? ModelConfigRules.composeEffective(input.tcodeBuiltinModelRules, input.hubManaged.models)
    : ModelConfigRules.composeEffective(input.tcodeBuiltinModelRules, input.personalModels);
}
