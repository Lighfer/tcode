import { skillCommand } from "./skillCommand.js";
import type { HubContext } from "../context.js";
import { CliUsageError, type CliCommand } from "./command.js";
import { configCommand } from "./configCommand.js";
import { doctorCommand } from "./doctorCommand.js";
import { pluginCommand } from "./pluginCommand.js";
import { scenesCommand } from "./scenesCommand.js";
import { shareCommand } from "./shareCommand.js";

const COMMANDS: readonly CliCommand[] = [
  configCommand,
  scenesCommand,
  pluginCommand,
  shareCommand,
  doctorCommand,
  skillCommand,
];

export function printHelp(): void {
  const lines = [
    "TCode Hub 内网服务",
    "",
    "用法: tcode-hub <命令> [参数]",
    "",
    "  serve                  启动 HTTP 服务（默认命令）",
    ...COMMANDS.flatMap((command) => command.usage.map((line) => `  ${line}`)),
    "",
    "环境变量: HUB_HOST HUB_PORT HUB_DATA_DIR HUB_PUBLIC_URL HUB_WEB_DIR 与 HUB_SHARE_* 系列上限",
    "客户端写接口: HUB_CLIENT_RATE_PER_SECOND（0 关闭限速）、HUB_CLIENT_RATE_BURST、HUB_MAX_TERMINALS（0 不限制终端数）",
    "用量明细保留: HUB_USAGE_RETENTION_DAYS（缺省 0 不清理；设置时不得小于 31 天）",
    "排查: 设置 HUB_DEBUG=1 后，命令失败时在原因之后附带调用堆栈",
    "管理台: 设置 HUB_ADMIN_TOKEN（至少 16 个字符）后在 /admin 提供管理页；可选 HUB_ADMIN_WEB_DIR、HUB_ADMIN_MAX_UPLOAD_MB",
  ];
  console.log(lines.join("\n"));
}

export async function runCliCommand(name: string, args: string[], hub: HubContext): Promise<void> {
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (!command) throw new CliUsageError(`未知命令: ${name}`);
  await command.run(args, hub);
}
