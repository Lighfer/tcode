import { withFileLock } from "@tcode/shared/node";
import { canonicalizePluginId, pluginIdAliases } from "./schema.js";

export const VISUALIZE_PLUGIN_ID = "visualize@tcode-plugins-official";
export const VISUALIZE_MIGRATION_KEY = "visualizeDefaultOffMigrated";

export function needsVisualizeMigration(parsed: unknown): boolean {
  if (!isRecord(parsed) || !isRecord(parsed.plugins)) return false;
  const plugins = parsed.plugins;
  const enabled = isRecord(plugins.enabledPlugins) ? plugins.enabledPlugins : {};
  return (
    plugins[VISUALIZE_MIGRATION_KEY] !== true && typeof enabled[VISUALIZE_PLUGIN_ID] === "boolean"
  );
}

/** 只处理加载时发现的待迁移文件，返回锁内观察到的开关，避免沿用迁移前的旧值。 */
export async function migrateVisualizeDefaultOffInFileConfig(
  filePath: string,
  options: {
    atomicWriteJson: (path: string, value: Record<string, unknown>) => Promise<void>;
    patchPluginEnabled: (
      parsed: Record<string, unknown>,
      pluginId: string,
      enabled: boolean,
    ) => Record<string, unknown>;
    readJsonConfigFileOrEmpty: (path: string) => Promise<Record<string, unknown>>;
    resolvePath: (path: string) => string;
  },
): Promise<boolean | undefined> {
  const resolvedPath = options.resolvePath(filePath);
  return withFileLock(resolvedPath, async () => {
    // 只锁写入不能防止迟到的启动快照覆盖刚刚重新开启的值，必须在同一文件锁内重读。
    const current = await options.readJsonConfigFileOrEmpty(resolvedPath);
    if (needsVisualizeMigration(current)) {
      await options.atomicWriteJson(
        resolvedPath,
        options.patchPluginEnabled(current, VISUALIZE_PLUGIN_ID, false),
      );
      return false;
    }
    const plugins = isRecord(current.plugins) ? current.plugins : {};
    const enabled = isRecord(plugins.enabledPlugins)
      ? plugins.enabledPlugins[VISUALIZE_PLUGIN_ID]
      : undefined;
    return typeof enabled === "boolean" ? enabled : undefined;
  });
}

/**
 * 读取单个配置文件里某个插件的原始选项（不合并其它层）。
 *
 * 敏感选项迁移要知道「这个 scope 的 config.json 里有哪些旧明文值」；合并后的有效配置分不出
 * 值来自哪一层，所以这里直接读目标文件。文件不存在时返回空对象。
 */
export async function readPluginOptionsFromFileConfig(
  filePath: string,
  pluginId: string,
  options: {
    readJsonConfigFileOrEmpty: (path: string) => Promise<Record<string, unknown>>;
    resolvePath: (path: string) => string;
  },
): Promise<Record<string, string | number | boolean>> {
  const parsed = await options.readJsonConfigFileOrEmpty(options.resolvePath(filePath));
  const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
  const pluginOptionsMap = isRecord(plugins.options) ? plugins.options : {};
  const canonicalPluginId = canonicalizePluginId(pluginId);
  const aliases = pluginIdAliases(canonicalPluginId);
  const legacyPluginId = aliases.length > 1 ? aliases[1] : undefined;
  const pluginOptions = isRecord(pluginOptionsMap[canonicalPluginId])
    ? pluginOptionsMap[canonicalPluginId]
    : legacyPluginId && isRecord(pluginOptionsMap[legacyPluginId])
      ? pluginOptionsMap[legacyPluginId]
      : {};
  return Object.fromEntries(
    Object.entries(pluginOptions).filter(
      (entry): entry is [string, string | number | boolean] =>
        typeof entry[1] === "string" ||
        typeof entry[1] === "number" ||
        typeof entry[1] === "boolean",
    ),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function patchPluginOptions(
  parsed: Record<string, unknown>,
  pluginId: string,
  options: Record<string, string | number | boolean>,
  clearOptionKeys: string[],
): Record<string, unknown> {
  const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
  const currentOptions = isRecord(plugins.options) ? plugins.options : {};
  const canonicalPluginId = canonicalizePluginId(pluginId);
  const aliases = pluginIdAliases(canonicalPluginId);
  const legacyPluginId = aliases.length > 1 ? aliases[1] : undefined;
  const currentPluginOptions = isRecord(currentOptions[canonicalPluginId])
    ? currentOptions[canonicalPluginId]
    : legacyPluginId && isRecord(currentOptions[legacyPluginId])
      ? currentOptions[legacyPluginId]
      : {};
  const nextOptions = { ...currentOptions };
  for (const id of aliases) delete nextOptions[id];
  const clearedOptionKeySet = new Set(clearOptionKeys);
  const retainedPluginOptions = Object.fromEntries(
    Object.entries(currentPluginOptions).filter(([key]) => !clearedOptionKeySet.has(key)),
  );

  return {
    ...parsed,
    plugins: {
      ...plugins,
      options: {
        ...nextOptions,
        // 敏感字段按脱敏合同不会回传 UI，二次保存普通字段时请求中自然缺少
        // 已存 secret。这里按 option key 合并，避免整对象替换把同 scope 的密钥静默清空。
        // 显式清除走 clearOptionKeys，先删除指定键，再合并本次输入；不会连带删除启用状态
        // 或同插件的其他配置。
        [canonicalPluginId]: {
          ...retainedPluginOptions,
          ...options,
        },
      },
    },
  };
}

export function patchPluginRemoved(
  parsed: Record<string, unknown>,
  pluginId: string,
): { next: Record<string, unknown>; removedEnabled: boolean; removedOptions: boolean } {
  const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
  const enabledPlugins = isRecord(plugins.enabledPlugins) ? plugins.enabledPlugins : {};
  const options = isRecord(plugins.options) ? plugins.options : {};
  const aliases = pluginIdAliases(pluginId);
  const removedEnabled = aliases.some((id) => id in enabledPlugins);
  const removedOptions = aliases.some((id) => id in options);
  if (!removedEnabled && !removedOptions) {
    return { next: parsed, removedEnabled, removedOptions };
  }

  const nextEnabled = { ...enabledPlugins };
  for (const id of aliases) delete nextEnabled[id];
  const nextOptions = { ...options };
  for (const id of aliases) delete nextOptions[id];

  return {
    next: {
      ...parsed,
      plugins: {
        ...plugins,
        enabledPlugins: nextEnabled,
        options: nextOptions,
      },
    },
    removedEnabled,
    removedOptions,
  };
}
