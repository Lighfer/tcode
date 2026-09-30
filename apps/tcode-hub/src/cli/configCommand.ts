import { ClientConfigError } from "../store/clientConfigs.js";
import { CliUsageError, requireArg, type CliCommand } from "./command.js";

function parseJsonValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliUsageError(`值必须是合法 JSON（字符串请带双引号）: ${text}`);
  }
}

/** 管理 /api/v1/client/configs 下发给客户端的配置项，覆盖 Hub 内置默认值。 */
export const configCommand: CliCommand = {
  name: "config",
  usage: [
    "config get [键]           查看下发给客户端的配置覆盖项",
    "config set <键> <JSON值>  设置配置项，例如 config set desktopContextPrompt '{\"enabled\":false}'",
    "config unset <键>         移除覆盖项，恢复 Hub 默认值",
  ],
  run(args, hub) {
    const action = requireArg(args, 0, "get | set | unset");
    if (action === "get") {
      const overrides = hub.clientConfigs.overrides();
      const key = args[1];
      console.log(JSON.stringify(key ? overrides[key] : overrides, null, 2));
      return;
    }
    const key = requireArg(args, 1, "配置键");
    if (action === "set") {
      const value = parseJsonValue(requireArg(args, 2, "JSON 值"));
      try {
        hub.clientConfigs.set(key, value);
      } catch (error) {
        if (error instanceof ClientConfigError) throw new CliUsageError(error.message);
        throw error;
      }
    } else if (action === "unset") {
      hub.clientConfigs.unset(key);
    } else {
      throw new CliUsageError(`未知子命令: ${action}`);
    }
    console.log(`已更新配置项: ${key}`);
  },
};
