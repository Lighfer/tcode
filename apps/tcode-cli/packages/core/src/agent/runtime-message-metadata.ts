import { runtimeInputMetadata } from "./runtime-input-presentation.js";
import { parseAgentListingDelta } from "./agent-listing-metadata.js";
import { parseEnvironmentAnnouncement } from "../context/sections/env-info.js";
import { parseInstructionAnnouncement } from "../context/sections/instruction-files.js";
import {
  isKnownSystemReminderSource,
  realUserRuntimeMetadata,
  legacySyntheticRuntimeMetadata,
  todoReminderRuntimeMetadata,
  systemReminderRuntimeMetadata,
  type RuntimeMessageMetadata,
} from "./message-history.js";

/** 解码磁盘隐藏提醒 metadata；只接受已知来源和各来源的结构化事实。 */
export function runtimeMessageMetadataFromPartMetadata(
  metadata: Record<string, unknown> | undefined,
): RuntimeMessageMetadata | undefined {
  const runtimeMessage = metadata?.runtimeMessage;
  if (!isRecord(runtimeMessage)) return undefined;

  const presentation = runtimeInputMetadata(runtimeMessage.inputPresentation);
  if (presentation) return presentation;
  const source = runtimeMessage.source;
  if (source === "interrupt_marker") return { source };
  if (source === "environment") {
    const environment = parseEnvironmentAnnouncement(runtimeMessage.environment);
    return { source, ...(environment ? { environment } : {}) };
  }
  if (source === "agent_listing_delta") {
    const delta = parseAgentListingDelta(runtimeMessage.agentListingDelta);
    return { source, ...(delta ? { agentListingDelta: delta } : {}) };
  }
  if (source === "context_prefix") {
    const instructions = parseInstructionAnnouncement(runtimeMessage.instructions);
    return { source, ...(instructions ? { instructions } : {}) };
  }
  if (source === "real_user") {
    return realUserRuntimeMetadata();
  }
  if (source === "legacy_synthetic") {
    return legacySyntheticRuntimeMetadata();
  }
  if (source === "todo_reminder") {
    return todoReminderRuntimeMetadata();
  }
  if (isKnownSystemReminderSource(source)) {
    return systemReminderRuntimeMetadata(source);
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
