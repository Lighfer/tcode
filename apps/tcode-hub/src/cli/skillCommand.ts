import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { buildSkillPackage } from "../skills/buildSkillPackage.js";
import type { CliCommand } from "./command.js";

export const skillCommand: CliCommand = {
  name: "skill",
  usage: [
    "skill build <准备目录> <清单.json> <输出.tcode-skill>  生成含完整依赖的离线技能包",
    "skill import <离线包>  校验并登记待发布版本（在管理页验证后发布）",
  ],
  async run(args, hub) {
    if (args[0] === "import" && args[1]) {
      const item = await hub.skills.stage(await readFile(resolve(args[1])));
      console.log(`技能包已登记：${item.name} ${item.version}，请在管理页完成发布`);
      return;
    }
    if (args[0] === "build" && args[1] && args[2] && args[3]) {
      const recipe = JSON.parse(await readFile(resolve(args[2]), "utf8"));
      const bytes = await buildSkillPackage({
        directory: resolve(args[1]),
        manifest: recipe.manifest,
        npmPackages: recipe.npmPackages,
        pythonPackages: recipe.pythonPackages,
        npmExecutable: recipe.npmExecutable,
        pythonExecutable: recipe.pythonExecutable,
        workDirectory: join(hub.config.dataDir, "skill-builds", randomUUID()),
      });
      await writeFile(resolve(args[3]), bytes);
      console.log("离线技能包已生成，请完成 Windows x64 离线运行验证后发布");
      return;
    }
    throw new Error("请使用 skill build 或 skill import，参数见帮助");
  },
};
