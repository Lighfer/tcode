// 随包 Agent 目录（resources/glm）的 electron-builder extraResources 条目。
import { resolveKoffiTargetPlatform } from "./koffi-package-assets.mjs";

const AGENT_RESOURCE_FILTER = ["**/*", "!**/*.map"];

/**
 * 返回指定平台键（如 win32-x64）需要复制的 Agent 目录条目。
 *
 * electron-builder 复制 extraResources 目录时无条件丢弃“来源目录根下的 node_modules”
 * （app-builder-lib 的 createFilter，filter 无法放行），复制整个 glm 的条目因此带不上
 * glm/node_modules。Windows 目标暂存在其中的 koffi 是 Job Object 进程树托管的依赖，
 * 必须再用一条以 node_modules 自身为来源的条目复制；其他平台没有暂存 koffi，不产生该条目。
 *
 * @param {string} platformKey bundled-agents 的平台键，形如 `win32-x64`。
 * @returns {{ from: string, to: string, filter: string[] }[]} 相对桌面包根目录的条目。
 */
export function agentBundleExtraResources(platformKey) {
  const stagedGlmDir = `bundled-agents/${platformKey}/glm`;
  const entries = [{ from: stagedGlmDir, to: "glm", filter: AGENT_RESOURCE_FILTER }];

  if (resolveKoffiTargetPlatform(platformKey)) {
    entries.push({
      from: `${stagedGlmDir}/node_modules`,
      to: "glm/node_modules",
      filter: AGENT_RESOURCE_FILTER,
    });
  }

  return entries;
}
