import { publishPlugin, unpublishPlugin } from "../marketplace/pluginPublisher.js";
import { CliUsageError, parseFlags, requireArg, type CliCommand } from "./command.js";

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/**
 * 内网插件市场的发布入口：管理员把从互联网/GitHub 取得的插件压缩包带入内网后执行 `plugin add`，
 * Hub 校验通过即对全部客户端可见。
 */
export const pluginCommand: CliCommand = {
  name: "plugin",
  usage: [
    "plugin add <zip文件> [--path <压缩包内插件目录>] [--category <分类>]  校验并发布插件包，同名替换",
    "plugin list                                                            列出已发布的插件",
    "plugin remove <名称>                                                   下架插件并删除包文件",
  ],
  async run(args, hub) {
    const action = requireArg(args, 0, "add | list | remove");
    if (action === "add") {
      const { positionals, flags } = parseFlags(args.slice(1), ["path", "category"]);
      const zipFile = requireArg(positionals, 0, "插件 zip 文件路径");
      const record = await publishPlugin(hub, zipFile, {
        path: flags.path,
        category: flags.category,
      });
      console.log(
        `已发布 ${record.name}@${record.version}（${formatSize(record.size)}，sha256=${record.sha256}）`,
      );
      return;
    }
    if (action === "list") {
      const plugins = hub.plugins.list();
      if (plugins.length === 0) {
        console.log("尚未发布任何插件");
        return;
      }
      for (const plugin of plugins) {
        const category = plugin.category ? ` [${plugin.category}]` : "";
        console.log(
          `${plugin.name}@${plugin.version}${category}  ${formatSize(plugin.size)}  ${plugin.sha256}`,
        );
      }
      return;
    }
    if (action !== "remove") throw new CliUsageError(`未知子命令: ${action}`);
    const name = requireArg(args, 1, "插件名称");
    console.log(
      (await unpublishPlugin(hub, name)) ? `已下架 ${name}` : `插件 ${name} 未发布，无需下架`,
    );
  },
};
