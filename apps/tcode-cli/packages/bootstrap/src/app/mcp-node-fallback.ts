import { join } from "node:path";
import type { Logger } from "@tcode/contracts";
import { createMcpNodeFallbackProvider, type McpNodeFallbackProvider } from "@tcode/adapters/mcp";
import { bundleBaseDirs } from "./bundled-plugins.js";

/** 随包 npm 相对 tcode.cjs 的位置；与 desktop prepare:agent-bundle 的 staging 目录同一约定。 */
const BUNDLED_NPM_RELATIVE_SEGMENTS = ["node-runtime", "npm"] as const;

export interface McpNodeFallbackRuntime {
  /** 入口文件目录、bundle 自身目录（按优先级）。 */
  baseDirs: readonly string[];
  /** `process.versions.electron`；undefined 表示 agent 不在 Electron Node 上运行。 */
  electronVersion: string | undefined;
  execPath: string;
  /** 当前解释器的真实 Node 版本；SEA 不得充当脚本解释器。 */
  nodeVersion?: string;
  isSea?: boolean;
}

export interface ResolveMcpNodeFallbackProviderOptions {
  cliStorageRoot: string;
  logger?: Logger;
  /** 测试注入；缺省读取当前进程。 */
  runtime?: McpNodeFallbackRuntime;
}

/**
 * 普通 Node 与 Electron Node 复用各自当前解释器，npm 只从本进程 bundle 目录解析。
 * SEA 不可用于脚本；远端既有 Node PATH 补全保留，不传递本机路径。
 */
export function resolveMcpNodeFallbackProvider(
  options: ResolveMcpNodeFallbackProviderOptions,
): McpNodeFallbackProvider | undefined {
  const runtime = options.runtime ?? currentRuntime();
  if (runtime.isSea || (!runtime.electronVersion && !runtime.nodeVersion)) return undefined;
  return createMcpNodeFallbackProvider({
    execPath: runtime.execPath,
    logger: options.logger,
    npmRootCandidates: bundledNpmRootCandidates(runtime.baseDirs),
    storageRoot: options.cliStorageRoot,
  });
}

export function bundledNpmRootCandidates(baseDirs: readonly string[]): string[] {
  return [...new Set(baseDirs.map((dir) => join(dir, ...BUNDLED_NPM_RELATIVE_SEGMENTS)))];
}

function currentRuntime(): McpNodeFallbackRuntime {
  return {
    baseDirs: bundleBaseDirs(),
    electronVersion: process.versions.electron,
    execPath: process.execPath,
    nodeVersion: process.versions.node,
    isSea: process.getBuiltinModule("node:sea")?.isSea() === true,
  };
}
