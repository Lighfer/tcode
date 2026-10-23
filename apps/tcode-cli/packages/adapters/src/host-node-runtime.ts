import type { McpStdioServerConfig } from "@tcode/contracts";
import { TCODE_PLUGIN_ID_ENV_KEY } from "@tcode/shared";

/** 当前 Host 已具有的 Node 能力；不从环境变量或插件清单选择解释器。 */
export interface HostNodeRuntime {
  executablePath: string;
  runAsNode: boolean;
}

interface HostNodeProcessFacts {
  execPath: string;
  electronVersion?: string;
  isSea: boolean;
  nodeVersion?: string;
}

/**
 * Desktop 的 Agent 运行在 Electron Helper 中，直接执行脚本必须启用 Node 模式。
 * 普通 Node 与远程 Host 可以原样执行；SEA 包含 CLI 主程序，不能把它当作普通脚本解释器。
 */
export function resolveHostNodeRuntime(
  facts: HostNodeProcessFacts = {
    execPath: process.execPath,
    electronVersion: process.versions.electron,
    isSea: isSeaRuntime(),
    nodeVersion: process.versions.node,
  },
): HostNodeRuntime | undefined {
  if (facts.isSea || !facts.nodeVersion) return undefined;
  return { executablePath: facts.execPath, runAsNode: Boolean(facts.electronVersion) };
}

/**
 * 只替换已加载插件声明的标准 Node 命令，保留显式解释器和普通用户 MCP 的选择。
 * 运行时转换发生在现有传输创建处，不改写插件缓存、配置对象或全局 PATH。
 */
export function resolvePluginNodeCommand(
  config: McpStdioServerConfig,
  runtime: HostNodeRuntime | undefined,
  platform: NodeJS.Platform = process.platform,
): McpStdioServerConfig {
  const command = platform === "win32" ? config.command.toLowerCase() : config.command;
  if (
    !runtime ||
    (command !== "node" && !(platform === "win32" && command === "node.exe")) ||
    !config.env?.[TCODE_PLUGIN_ID_ENV_KEY]?.trim() ||
    (config.source?.kind !== "plugin" && config.source?.kind !== "builtin")
  ) {
    return config;
  }
  return {
    ...config,
    command: runtime.executablePath,
    // 清单中的值不能关闭 Node 模式，否则会启动桌面主程序并触发系统注册等副作用。
    env: runtime.runAsNode ? { ...config.env, ELECTRON_RUN_AS_NODE: "1" } : config.env,
  };
}

/**
 * 开发技能显式调用宿主解释器，避免要求新终端安装 Node 或改动用户项目的 Node 选择。
 * Windows 环境键不区分大小写，因此先清除所有同名残留项，再写入当前 Host 的事实。
 */
export function withHostNodeRuntimeEnv(
  source: NodeJS.ProcessEnv,
  runtime: HostNodeRuntime | undefined,
): NodeJS.ProcessEnv {
  const env = { ...source };
  for (const key of Object.keys(env)) {
    const canonical = key.toUpperCase();
    if (canonical === "TCODE_NODE_EXECUTABLE" || canonical === "TCODE_NODE_RUN_AS_NODE") {
      delete env[key];
    }
  }
  if (runtime) {
    env.TCODE_NODE_EXECUTABLE = runtime.executablePath;
    env.TCODE_NODE_RUN_AS_NODE = runtime.runAsNode ? "1" : "0";
  }
  return env;
}

/** SEA 探针只读取 Node 内置模块，不加载工作区或环境指定的实现。 */
function isSeaRuntime(): boolean {
  return process.getBuiltinModule("node:sea")?.isSea() === true;
}
