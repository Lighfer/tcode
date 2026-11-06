import { dirname } from "node:path";
/** 内置技能包（bundled-skills.ts）沿同一组候选目录定位，保证两类内置资产在每种运行布局下同进同出。 */
export function candidateBaseDirs(): string[] {
  // 修复原因：Electron app-server 运行在 resources/glm/tcode.cjs，官方插件资源也随桌面包
  // stage 到同级 packages/*-plugin。候选目录必须优先看入口文件目录，避免生产态退回到
  // monorepo-only 的 __dirname 查找假设。
  return [...bundleBaseDirs(), process.cwd()];
}

/** 仅返回进程入口与 bundle 的实际目录，供随包可执行资源解析，不能从用户 cwd 加载 npm。 */
export function bundleBaseDirs(): string[] {
  return [entrypointDir(), runtimeDir()].filter((dir): dir is string => typeof dir === "string");
}

function runtimeDir(): string | undefined {
  return typeof __dirname === "string" ? __dirname : undefined;
}

function entrypointDir(): string | undefined {
  return process.argv[1] ? dirname(process.argv[1]) : undefined;
}
