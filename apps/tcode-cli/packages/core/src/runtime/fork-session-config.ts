import type { SessionId, SessionStorePort } from "@tcode/contracts";
import type { AgentRuntimeInternal } from "./internal.js";
import { buildExecutionStateEntry, readRuntimeExecutionState } from "./execution-state.js";
import { buildWorkModeEntry } from "./session-work-mode.js";

export function buildForkSessionConfigEntries(
  runtime: AgentRuntimeInternal,
  child: SessionId,
  executionState = readRuntimeExecutionState(runtime),
) {
  return [
    buildExecutionStateEntry(child, executionState),
    buildWorkModeEntry(child, runtime.config.workMode ?? "coding"),
  ];
}

/** legacy fork 保留原入口；新 stable fork 使用同一配置内容的原子 bundle。 */
export async function persistForkSessionConfig(
  store: SessionStorePort,
  runtime: AgentRuntimeInternal,
  child: SessionId,
): Promise<void> {
  for (const entry of buildForkSessionConfigEntries(runtime, child))
    await store.saveSessionEntry?.(entry);
}
