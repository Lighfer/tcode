import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { skillDigest } from "@tcode/shared/hub-skills-node";
import type { HubContext } from "../context.js";

/** 随包内容已在发布时验证；摘要去重同时尊重管理员后续下架和版本选择。 */
export async function seedBundledSkills(
  hub: HubContext,
  directory = join(dirname(fileURLToPath(import.meta.url)), "skills"),
): Promise<void> {
  const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const seen = hub.settings.getJson<Record<string, string[]>>("skills.bundledSeen", {});
  for (const name of names.sort()) {
    if (!name.endsWith(".tcode-skill")) continue;
    const bytes = await readFile(join(directory, name));
    const sha256 = skillDigest(bytes);
    if (Object.values(seen).some((values) => values.includes(sha256))) continue;
    const draft = await hub.skills.stage(bytes);
    if (!seen[draft.id] && !hub.skills.list().some((item) => item.id === draft.id))
      hub.skills.publish(draft.id, draft.sha256, true);
    seen[draft.id] = [...(seen[draft.id] ?? []), sha256];
    hub.settings.setJson("skills.bundledSeen", seen);
  }
}
