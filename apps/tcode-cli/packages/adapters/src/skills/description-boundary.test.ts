import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { NodeSkillAdapter } from "./index.js";

async function writeSkill(root: string, name: string, description: string) {
  const directory = join(root, name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
    "utf8",
  );
}

test("技能描述 1024 字符保留，1025 截断并告警，代理对边界不产生孤立代理项", async () => {
  const root = await mkdtemp(join(tmpdir(), "tcode-skill-description-"));
  try {
    const exact = "a".repeat(1024);
    const over = "b".repeat(1025);
    const surrogate = `${"c".repeat(1023)}😀d`;
    await writeSkill(root, "exact-1024", exact);
    await writeSkill(root, "over-1025", over);
    await writeSkill(root, "surrogate-boundary", surrogate);
    const adapter = new NodeSkillAdapter();
    const outcome = await adapter.discoverSkills({
      workingDirectory: root,
      roots: [{ path: root, scope: "project", source: "tcode", priority: 1 }],
    });
    const byName = new Map(outcome.skills.map((skill) => [skill.name, skill]));

    assert.equal(byName.get("exact-1024")?.description, exact);
    assert.equal(byName.get("over-1025")?.description, over.slice(0, 1024));
    const truncatedWarnings = outcome.diagnostics.filter(
      (diagnostic) => diagnostic.code === "skill_description_too_long",
    );
    assert.deepEqual(truncatedWarnings.map((diagnostic) => diagnostic.skillName).sort(), [
      "over-1025",
      "surrogate-boundary",
    ]);
    assert.equal(
      truncatedWarnings.every((diagnostic) => diagnostic.severity === "warning"),
      true,
    );

    const cut = byName.get("surrogate-boundary")?.description ?? "";
    assert.equal(cut, "c".repeat(1023));
    assert.equal(cut.length <= 1024, true);
    assert.equal(cut.isWellFormed(), true);
    assert.equal(cut.includes("😀"), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
