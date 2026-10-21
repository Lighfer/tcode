import type { Logger, TraceContext } from "@tcode/contracts";
import { loadTCodeAgentProfiles } from "../subagents.js";
import { subagentProfilesFromSnapshot } from "../subagent-runtime-config.js";
import type { TCodeAppOptions } from "./types.js";

/** Host 已提供快照时复用其唯一配置来源；独立 CLI 才读取当前执行目录的文件。 */
export async function loadAppSubagentProfiles(
  options: TCodeAppOptions,
  params: {
    logger: Logger;
    traceContext: TraceContext;
    storageRoot: string;
    workingDirectory: string;
  },
): Promise<{
  snapshot:
    | Awaited<ReturnType<NonNullable<TCodeAppOptions["readSubagentRuntimeConfig"]>>>
    | undefined;
  outcome:
    | Awaited<ReturnType<typeof loadTCodeAgentProfiles>>
    | ReturnType<typeof subagentProfilesFromSnapshot>;
}> {
  const snapshot = await options.readSubagentRuntimeConfig?.({
    signal: new AbortController().signal,
    traceContext: params.traceContext,
  });
  const outcome = snapshot
    ? subagentProfilesFromSnapshot(snapshot)
    : await loadTCodeAgentProfiles({
        ...params,
        additionalDirectories: options.additionalDirectories,
      });
  return { snapshot, outcome };
}
