// ============================================================
// CLI Prefix Section Builder
// ============================================================

import type { ContextSection } from "../types.js";
import { estimateTokens } from "../utils.js";

const CLI_PREFIX_PROMPT = "You are TCode, an interactive coding agent";

export function buildCliPrefixSection(workMode?: import("@tcode/shared").WorkMode): ContextSection {
  const content =
    workMode === "office"
      ? "You are TCode, an interactive assistant for knowledge work"
      : CLI_PREFIX_PROMPT;

  return {
    name: "CLI Prefix",
    source: "cli_prefix",
    injectionTarget: "system",
    cacheHint: "stable",
    chars: content.length,
    tokens: estimateTokens(content),
    content,
    preview: content.slice(0, 100),
  };
}
