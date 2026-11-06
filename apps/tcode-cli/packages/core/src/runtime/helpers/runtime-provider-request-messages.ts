import type { RuntimeMessageEntry } from "../../agent/message-history.js";
import type { Model } from "../deps.js";
import type { AgentRuntimeConfig } from "../types.js";
import {
  buildProviderRequestMessages,
  type ProviderRequestMessageProjectionResult,
} from "./provider-request-messages.js";

export function buildRuntimeProviderRequestMessages(
  runtime: { readonly config: Pick<AgentRuntimeConfig, "midConversationSystem"> },
  input: {
    entries: readonly RuntimeMessageEntry[];
    applyCacheControl?: boolean;
    model: Model;
  },
): ProviderRequestMessageProjectionResult {
  const useMidConversationSystem = shouldUseMidConversationSystem(runtime.config, input.model);
  return buildProviderRequestMessages({
    ...input,
    useMidConversationSystem,
    foldRemindersIntoToolResults:
      input.model.requestCapabilities?.foldRemindersIntoToolResults === true,
  });
}

/** Harness说明与真实provider投影共用MCS判定，不允许两处描述不同送达通道。 */
export function shouldUseMidConversationSystem(
  config: Pick<AgentRuntimeConfig, "midConversationSystem">,
  model: Pick<Model, "properties">,
): boolean {
  return (
    config.midConversationSystem?.mode === "force" || model.properties.supportsMidConversationSystem
  );
}
