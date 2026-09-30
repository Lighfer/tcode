import { collectHubOverview } from "../overview.js";
import type { CliCommand } from "./command.js";

/** 输出运行环境概况，便于排查数据目录、数据库与内置模型目录发布状态。 */
export const doctorCommand: CliCommand = {
  name: "doctor",
  usage: ["doctor                查看数据目录、数据库版本与各类内容的发布状态"],
  async run(_args, hub) {
    const overview = await collectHubOverview(hub);
    const { catalog } = overview;
    const catalogLine =
      catalog.kind === "missing"
        ? "未发布"
        : catalog.kind === "invalid"
          ? `已发布但无法解析（${catalog.reason}）`
          : `已发布 (revision ${catalog.catalog.revision})`;
    const deployed = (value: boolean): string => (value ? "已部署" : "未部署");
    const lines = [
      `数据目录: ${overview.dataDir}`,
      `数据库: ${overview.database.path} (结构版本 ${overview.database.schemaVersion})`,
      `静态根目录: ${overview.staticDir}`,
      `分享落地页目录: ${hub.config.webDir} (${deployed(overview.landingPageDeployed)})`,
      overview.adminEnabled
        ? `管理台: 已启用，管理页目录 ${hub.config.admin.webDir} (${deployed(overview.adminPageDeployed)})`
        : "管理台: 未启用（未设置 HUB_ADMIN_TOKEN）",
      `场景模板数量: ${overview.counts.scenes}`,
      `推荐模型配置数量: ${overview.counts.providerPresets}`,
      `已发布插件数量: ${overview.counts.plugins}`,
      `有效分享数量: ${overview.counts.shares}`,
      `内置模型目录: ${catalogLine}`,
    ];
    console.log(lines.join("\n"));
  },
};
