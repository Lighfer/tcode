import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";

type SkillsServiceModule = typeof import("../src/skills/skillsService.js");

let tempRoot = "";
let previousHome: string | undefined;
let previousUserProfile: string | undefined;
let previousDataBaseDir: string | undefined;
let skillsServiceModule: SkillsServiceModule;

before(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "tcode-skills-description-"));
  previousHome = process.env.HOME;
  previousUserProfile = process.env.USERPROFILE;
  previousDataBaseDir = process.env.TCODE_DATA_BASE_DIR;
  process.env.HOME = join(tempRoot, "home");
  process.env.USERPROFILE = join(tempRoot, "home");
  process.env.TCODE_DATA_BASE_DIR = join(tempRoot, "data");
  skillsServiceModule = await import("../src/skills/skillsService.js");
});

after(async () => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  if (previousUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = previousUserProfile;
  if (previousDataBaseDir === undefined) delete process.env.TCODE_DATA_BASE_DIR;
  else process.env.TCODE_DATA_BASE_DIR = previousDataBaseDir;
  await rm(tempRoot, { recursive: true, force: true });
});

async function writeSkill(root: string, name: string, description: string) {
  const directory = join(root, name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
    "utf8",
  );
}

test("桌面技能服务与 CLI 一致：1024 保留、1025 截断告警、代理对边界不产生孤立代理项", async () => {
  const workspace = join(tempRoot, "workspace");
  const skillsRoot = join(workspace, ".tcode", "skills");
  const exact = "a".repeat(1024);
  const over = "b".repeat(1025);
  const surrogate = `${"c".repeat(1023)}😀d`;
  await writeSkill(skillsRoot, "exact-1024", exact);
  await writeSkill(skillsRoot, "over-1025", over);
  await writeSkill(skillsRoot, "surrogate-boundary", surrogate);

  const outcome = await skillsServiceModule.__INTERNAL__.discoverSkills({
    workspacePath: workspace,
    includeUserSkills: false,
    provider: "glm",
  });
  const byName = new Map(outcome.skills.map((skill) => [skill.name, skill]));
  assert.equal(byName.get("exact-1024")?.description, exact);
  assert.equal(byName.get("over-1025")?.description, over.slice(0, 1024));

  const warnings = outcome.diagnostics.filter(
    (diagnostic) => diagnostic.code === "skill_description_too_long",
  );
  assert.deepEqual(warnings.map((diagnostic) => diagnostic.skillName).sort(), [
    "over-1025",
    "surrogate-boundary",
  ]);
  assert.equal(
    warnings.every((diagnostic) => diagnostic.severity === "warning"),
    true,
  );
  assert.ok(warnings.every((diagnostic) => diagnostic.message.includes("1024")));

  const cut = byName.get("surrogate-boundary")?.description ?? "";
  assert.equal(cut, "c".repeat(1023));
  assert.equal(cut.length <= 1024, true);
  assert.equal(cut.isWellFormed(), true);
  assert.equal(cut.includes("😀"), false);
});
