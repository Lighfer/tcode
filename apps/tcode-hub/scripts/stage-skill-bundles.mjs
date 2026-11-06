import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { resolveBundledHubSkills } from "../../../scripts/source-assets.mjs";

/** 仅打包与离线实测记录摘要一致的技能，避免漏带依赖或误带未验证的新下载。 */
export async function stageSkillBundles(destination, source = process.env.TCODE_HUB_SKILLS_DIR) {
  const packages = await resolveBundledHubSkills({ source });
  await mkdir(destination, { recursive: true });
  for (const item of packages) {
    await cp(item.path, join(destination, `${item.id}.tcode-skill`));
  }
}
