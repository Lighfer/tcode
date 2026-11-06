import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { OfficialPluginDefinition } from "./official-plugin-definitions.js";
export const SEED_MARKER_FILE = ".tcode-plugin-seed.json";
/** 检查既有缓存的固定文件事实，不重算哈希、不写配置或安装状态。 */
export function isSeedCurrent(
  targetRoot: string,
  plugin: {
    hash: string;
    definition: OfficialPluginDefinition;
    files: readonly { path: string }[];
  },
): boolean {
  const markerPath = join(targetRoot, SEED_MARKER_FILE);
  if (!existsSync(markerPath)) return false;
  try {
    const marker = JSON.parse(readFileSync(markerPath, "utf8")) as {
      hash?: unknown;
      pluginVersion?: unknown;
    };
    // marker 记录来源版本，文件可能在之后丢失；只核验固定声明，不重复哈希或遍历整个缓存。
    return (
      marker.hash === plugin.hash &&
      marker.pluginVersion === plugin.definition.version &&
      isSeedUsable(targetRoot, plugin.definition) &&
      plugin.files.every((file) => isSeedFile(join(targetRoot, ...file.path.split("/"))))
    );
  } catch {
    return false;
  }
}

/**
 * 旧版本缓存只要插件清单和运行所需文件完整，就可以继续服务当前会话。
 * marker hash 不匹配只表示需要升级，不能把一个可用的旧缓存当成启动失败。
 */
export function isSeedUsable(targetRoot: string, definition: OfficialPluginDefinition): boolean {
  try {
    const manifest = JSON.parse(
      readFileSync(join(targetRoot, ".tcode-plugin", "plugin.json"), "utf8"),
    ) as { name?: unknown };
    if (manifest.name !== definition.name) return false;
  } catch {
    return false;
  }

  return (definition.requiredSeedPaths ?? []).every((requiredPath) =>
    isSeedFile(join(targetRoot, ...requiredPath.split("/"))),
  );
}

function isSeedFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
