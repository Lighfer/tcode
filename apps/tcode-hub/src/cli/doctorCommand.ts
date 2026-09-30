import { existsSync } from "node:fs";
import { describePublishedRelease } from "../catalog/builtinRelease.js";
import type { CliCommand } from "./command.js";

/** 输出运行环境概况，便于排查数据目录、数据库与内置模型目录发布状态。 */
export const doctorCommand: CliCommand = {
  name: "doctor",
  usage: ["doctor                查看数据目录、数据库版本与各类内容的发布状态"],
  async run(_args, hub) {
    const version = hub.db.prepare("PRAGMA user_version").get() as { user_version: number };
    const catalog = await describePublishedRelease(hub.paths);
    const catalogLine =
      catalog.kind === "missing"
        ? "未发布"
        : catalog.kind === "invalid"
          ? `已发布但无法解析（${catalog.reason}）`
          : `已发布 (revision ${catalog.catalog.revision})`;
    const lines = [
      `数据目录: ${hub.config.dataDir}`,
      `数据库: ${hub.paths.database} (结构版本 ${version.user_version})`,
      `静态根目录: ${hub.paths.staticDir}`,
      `分享落地页目录: ${hub.config.webDir} (${existsSync(hub.config.webDir) ? "已部署" : "未部署"})`,
      `场景模板数量: ${hub.scenes.list().length}`,
      `已发布插件数量: ${hub.plugins.list().length}`,
      `有效分享数量: ${hub.shares.listConfirmed().length}`,
      `内置模型目录: ${catalogLine}`,
    ];
    console.log(lines.join("\n"));
  },
};
