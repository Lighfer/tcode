import { cp, mkdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";

/** 仅打包与离线实测记录摘要一致的技能，避免漏带依赖或误带未验证的新下载。 */
export async function stageSkillBundles(destination, source = process.env.TCODE_HUB_SKILLS_DIR) {
  if (!source) throw new Error("请设置 TCODE_HUB_SKILLS_DIR，指向已完成离线验证的技能包目录");
  const root = resolve(source);
  const proof = JSON.parse(await readFile(join(root, "verification.json"), "utf8"));
  await mkdir(destination, { recursive: true });
  for (const id of ["archify", "ui-ux-pro-max"]) {
    const name = `${id}.tcode-skill`;
    const bytes = await readFile(join(root, name));
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (
      proof[id]?.sha256 !== digest ||
      proof[id]?.offlineExecution !== true ||
      proof[id]?.originalFilesUnchanged !== true
    )
      throw new Error(`技能 ${id} 缺少当前包的离线实测证明`);
    await cp(join(root, name), join(destination, name));
  }
}
