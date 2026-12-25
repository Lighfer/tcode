import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSubagentsService } from "../src/subagents/subagentsService.js";

test("子代理服务拒绝任意大小写及首尾空白的保留名称，且不生成 Markdown 文件", async () => {
  const homeDir = await mkdtemp(join(tmpdir(), "tcode-subagents-reserved-"));
  const service = createSubagentsService({ homeDir });
  try {
    for (const name of [
      "Explore",
      "explore",
      "EXPLORE",
      "general-purpose",
      "General-Purpose",
      " general-purpose ",
      "  explore  ",
    ]) {
      await assert.rejects(
        () =>
          service.createAgent({
            config: { name, description: "测试描述", systemPrompt: "测试提示词" },
            provider: "glm",
          }),
        /reserved by a built-in agent/u,
        `${JSON.stringify(name)} 应被服务层拒绝`,
      );
    }

    const files = await readdir(join(homeDir, ".tcode", "agents")).catch(() => []);
    assert.deepEqual(files, [], "保留名不应落盘为用户子代理文件");

    await mkdir(join(homeDir, ".tcode", "agents"), { recursive: true });
    await writeFile(
      join(homeDir, ".tcode", "agents", "reviewer.md"),
      "---\nname: reviewer\ndescription: 测试描述\n---\n测试提示词\n",
      "utf8",
    );
    for (const name of ["Explore", " EXPLORE ", "General-Purpose"]) {
      await assert.rejects(
        () =>
          service.updateAgent({
            agentId: "reviewer",
            config: { name, description: "测试描述", systemPrompt: "测试提示词" },
            provider: "glm",
          }),
        /reserved by a built-in agent/u,
        `${JSON.stringify(name)} 更新时也应被拒绝`,
      );
    }
    assert.equal((await readdir(join(homeDir, ".tcode", "agents"))).includes("explore.md"), false);
  } finally {
    service.disposeAll();
    await rm(homeDir, { recursive: true, force: true });
  }
});
