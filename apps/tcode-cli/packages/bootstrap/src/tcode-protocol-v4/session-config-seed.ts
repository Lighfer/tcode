import type { ModelSelectedPayload } from "@tcode/contracts";
import type { ConversationDelta, SessionConfigState } from "@tcode/shared/tcode-protocol-v4";
export interface SessionConfigSeed {
  workMode?: import("@tcode/shared").WorkMode;
  permissionGrant?: { interactionId: string };
  planEnabled?: boolean;
  modelSelection?: ModelSelectedPayload["modelSelection"];
  provider?: string;
  model?: string;
  thought?: string;
  thoughtLevels?: readonly string[];
  mode?: string;
}

export function projectLockedWorkMode(
  config: SessionConfigState,
  payload: unknown,
): ConversationDelta[] {
  const mode = (payload as { workMode?: unknown }).workMode;
  if ((mode !== "coding" && mode !== "office") || config.workMode === mode) return [];
  return [{ op: "state.updated", patch: { config: { ...config, workMode: mode } } }];
}
