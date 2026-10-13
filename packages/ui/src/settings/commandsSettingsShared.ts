import {
  TCODE_AGENT_PROVIDER,
  TCODE_COMMAND_AGENT_SOURCES,
  type TCodeProvider,
  type CommandAgentSource,
} from "@tcode/shared";

export const COMMAND_AGENT_SOURCES = [
  ...TCODE_COMMAND_AGENT_SOURCES,
] as const satisfies readonly CommandAgentSource[];

export const COMMAND_AGENT_SOURCE_META: Record<
  CommandAgentSource,
  {
    labelId: string;
    provider: TCodeProvider;
    pathHint: string;
  }
> = {
  tcodeAgent: {
    labelId: "settings.commands.source.tcodeAgent",
    pathHint: "~/.tcode/commands",
    provider: TCODE_AGENT_PROVIDER,
  },
};
