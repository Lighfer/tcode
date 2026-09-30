import { readFile, writeFile } from "node:fs/promises";
import { parseSceneConfigs } from "../store/scenes.js";
import { CliUsageError, requireArg, type CliCommand } from "./command.js";

/**
 * 场景模板（定时任务、草稿建议等）来自官方接口响应：
 * 在有外网的机器上保存 /api/v1/client/scenes 的响应，再导入到 Hub 即可同步官方模板。
 */
export const scenesCommand: CliCommand = {
  name: "scenes",
  usage: [
    "scenes import <文件>  用文件内容整体替换场景模板（数组或官方接口响应均可）",
    "scenes export [文件]  导出当前场景模板；不带文件名时输出到标准输出",
  ],
  async run(args, hub) {
    const action = requireArg(args, 0, "import | export");
    if (action === "import") {
      const file = requireArg(args, 1, "场景文件路径");
      const scenes = parseSceneConfigs(JSON.parse(await readFile(file, "utf8")));
      hub.scenes.replaceAll(scenes);
      console.log(`已导入 ${scenes.length} 个场景模板`);
      return;
    }
    if (action !== "export") throw new CliUsageError(`未知子命令: ${action}`);
    const content = JSON.stringify(hub.scenes.list(), null, 2);
    const file = args[1];
    if (file) {
      await writeFile(file, content, "utf8");
      console.log(`已导出到 ${file}`);
    } else {
      console.log(content);
    }
  },
};
