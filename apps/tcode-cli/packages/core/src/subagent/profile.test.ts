import assert from "node:assert/strict";
import test from "node:test";
import type { AgentProfile } from "@tcode/shared";
import { normalizeAgentProfiles } from "./profile.js";

function profile(name: string, source: AgentProfile["source"]): AgentProfile {
  return {
    name,
    description: `${name} description`,
    source,
    systemPrompt: `${name} prompt`,
  };
}

test("运行期归一化忽略保留名 profile，内置 Explore/general-purpose 不被覆盖", () => {
  const normalized = normalizeAgentProfiles(
    [
      profile("Explore", "user"),
      profile(" explore ", "project"),
      profile("EXPLORE", "user"),
      profile("General-Purpose", "project"),
      profile("reviewer", "user"),
    ],
    {
      builtInModelSelectionOverrides: {},
      builtInModelInheritParent: [],
    },
  );
  assert.deepEqual(
    normalized.map((item) => item.name),
    ["general-purpose", "Explore", "reviewer"],
  );
  const explore = normalized.find((item) => item.name === "Explore");
  assert.equal(explore?.source, "built-in");
  assert.equal(explore?.description.startsWith("Read-only search agent"), true);
  const generalPurpose = normalized.find((item) => item.name === "general-purpose");
  assert.equal(generalPurpose?.source, "built-in");
  assert.equal(normalized.find((item) => item.name === "reviewer")?.source, "user");
});
