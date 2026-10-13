import { z } from "zod";
import type { CommandAgentSource } from "./command-types.js";
import type { TCodeProvider } from "./tcode-task-types-core.js";

export const TCODE_AGENT_PROVIDER = "glm" satisfies TCodeProvider;
export const TCODE_AGENT_PROVIDER_LABEL = "TCode Agent";
export const TCODE_COMMAND_AGENT_SOURCE = "tcodeAgent" satisfies CommandAgentSource;

/**
 * 解析持久化/relay 数据时的 provider 归一 schema：
 * 已移除的第三方 provider 历史值仅作为归一化输入保留，统一收敛为 glm；
 * 其它非法值保持拒绝，与收窄前的校验边界一致。
 */
export const legacyTCodeProviderSchema = z
  .enum(["claude", "opencode", "gemini", "codex", "glm"])
  .transform((): typeof TCODE_AGENT_PROVIDER => TCODE_AGENT_PROVIDER);

export const TCODE_ENABLED_AGENT_PROVIDERS = [
  TCODE_AGENT_PROVIDER,
] as const satisfies readonly TCodeProvider[];

export const TCODE_COMMAND_AGENT_SOURCES = [
  TCODE_COMMAND_AGENT_SOURCE,
] as const satisfies readonly CommandAgentSource[];

export function normalizeAgentProviderToTCodeAgent(
  _provider?: TCodeProvider | null,
): TCodeProvider {
  return TCODE_AGENT_PROVIDER;
}

export function normalizeAgentProvidersToTCodeAgent(
  _providers?: ReadonlyArray<TCodeProvider> | null,
): TCodeProvider[] {
  return [...TCODE_ENABLED_AGENT_PROVIDERS];
}

export function normalizeCommandAgentSourceToTCodeAgent(
  _agentSource?: CommandAgentSource | null,
): CommandAgentSource {
  return TCODE_COMMAND_AGENT_SOURCE;
}

export function isTCodeAgentProvider(
  provider: TCodeProvider | null | undefined,
): provider is typeof TCODE_AGENT_PROVIDER {
  return provider === TCODE_AGENT_PROVIDER;
}
