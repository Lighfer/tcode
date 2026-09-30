/**
 * tcode-hub 公开契约：运行配置、运行时依赖与管理命令的类型。
 * HTTP 接口的线上约定见 hub.spec.md；这里只导出进程内可复用的类型，实现细节留在模块内部。
 */
export type { CliCommand } from "./cli/command.js";
export type { HubConfig, HubPaths, ShareLimits } from "./config.js";
export type { HubContext } from "./context.js";
