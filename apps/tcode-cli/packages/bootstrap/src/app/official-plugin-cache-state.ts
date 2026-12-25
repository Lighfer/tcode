import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathExists } from "./official-plugin-cache-fs.js";
import type { OfficialPluginDefinition } from "./official-plugin-definitions.js";

export const SEED_MARKER_FILE = ".tcode-plugin-seed.json";

/** 检查既有缓存的固定文件事实，不重算哈希、不写配置或安装状态。 */
export async function isSeedCurrent(
  targetRoot: string,
  plugin: {
    hash?: string;
    buildIdentity?: string;
    definition: OfficialPluginDefinition;
    files: readonly { path: string }[];
  },
): Promise<boolean> {
  const markerPath = join(targetRoot, SEED_MARKER_FILE);
  if (!(await pathExists(markerPath))) return false;
  try {
    const marker = JSON.parse(await readFile(markerPath, "utf8")) as {
      hash?: unknown;
      buildIdentity?: unknown;
      pluginVersion?: unknown;
    };
    return (
      // filesystem 以发布版本为准，兼容旧 marker 的 hash；SEA 继续验证内嵌资源摘要。
      (plugin.hash === undefined || marker.hash === plugin.hash) &&
      marker.pluginVersion === plugin.definition.version &&
      // node-repl-host 的 build-identity.json 同时记录 cuaHelperBuildId 与 server.js 的
      // serverSha256；版本号不变时只比较版本会继续使用旧产物缓存。
      marker.buildIdentity === plugin.buildIdentity &&
      (await isSeedUsable(targetRoot, plugin.definition))
    );
  } catch {
    return false;
  }
}

/**
 * 旧版本缓存只要插件清单和运行所需文件完整，就可以继续服务当前会话。
 * marker hash 不匹配只表示需要升级，不能把一个可用的旧缓存当成启动失败。
 */
export async function isSeedUsable(
  targetRoot: string,
  definition: OfficialPluginDefinition,
): Promise<boolean> {
  try {
    const manifest = JSON.parse(
      await readFile(join(targetRoot, ".tcode-plugin", "plugin.json"), "utf8"),
    ) as { name?: unknown };
    if (manifest.name !== definition.name) return false;
  } catch {
    return false;
  }

  for (const requiredPath of definition.requiredSeedPaths ?? []) {
    if (!(await pathExists(join(targetRoot, ...requiredPath.split("/"))))) return false;
  }
  return true;
}
