import { z } from "zod";
import type { CommandAgentSource } from "./command-types.js";
import type { TCodeProvider } from "./tcode-task-types-core.js";

export const TCODE_AGENT_PROVIDER = "glm" satisfies TCodeProvider;
export const TCODE_AGENT_PROVIDER_LABEL = "TCode Agent";
export const TCODE_COMMAND_AGENT_SOURCE = "tcodeAgent" satisfies CommandAgentSource;

export const tcodeAgentProviderSchema = z.literal(TCODE_AGENT_PROVIDER);

export const TCODE_COMMAND_AGENT_SOURCES = [
  TCODE_COMMAND_AGENT_SOURCE,
] as const satisfies readonly CommandAgentSource[];

export function normalizeAgentProviderToTCodeAgent(
  _provider?: TCodeProvider | null,
): TCodeProvider {
  return TCODE_AGENT_PROVIDER;
}

export function isTCodeAgentProvider(
  provider: TCodeProvider | null | undefined,
): provider is typeof TCODE_AGENT_PROVIDER {
  return provider === TCODE_AGENT_PROVIDER;
}
