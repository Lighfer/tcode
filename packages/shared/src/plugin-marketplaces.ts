export interface DefaultPluginMarketplace {
  id: string;
  /** 省略表示本地 bundled，不登记远端 source。 */
  source?: string;
  name: string;
  description: string;
  pluginCount: number;
  lastUpdated?: string;
}

export const TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID = "tcode-plugins-official";

export const OFFICIAL_OFFICE_PLUGIN_IDS: ReadonlySet<string> = new Set([
  "documents@tcode-plugins-official",
  "pdf@tcode-plugins-official",
  "presentations@tcode-plugins-official",
  "spreadsheets@tcode-plugins-official",
]);

/** 已验证来源的插件 ID 共用启停派生；新项自身抑制最高，新显式值覆盖旧聚合继承。 */
export function resolveOfficePluginEnabled(
  config: { enabledPlugins: Record<string, boolean>; suppressedBuiltins: readonly string[] },
  id: string,
  defaultEnabled: boolean,
): boolean {
  const office = OFFICIAL_OFFICE_PLUGIN_IDS.has(id);
  if (office && config.suppressedBuiltins.includes(id)) return false;
  const explicit = config.enabledPlugins[id];
  if (typeof explicit === "boolean") return explicit;
  if (!office) return defaultEnabled;
  const legacyId = "document-skills@tcode-plugins-official";
  if (config.suppressedBuiltins.includes(legacyId)) return false;
  return config.enabledPlugins[legacyId] ?? defaultEnabled;
}

export const OFFICIAL_PLUGIN_MARKETPLACE_SOURCE_KIND = "bundled" as const;

/** 旧版官方市场默认 source；ensure 时改写成 bundled，不再拉取。 */
export const RETIRED_OFFICIAL_PLUGIN_MARKETPLACE_URL =
  "https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json";

export function createOfficialBundledMarketplaceSource(): {
  source: typeof OFFICIAL_PLUGIN_MARKETPLACE_SOURCE_KIND;
} {
  return { source: OFFICIAL_PLUGIN_MARKETPLACE_SOURCE_KIND };
}

export function isRetiredOfficialPluginMarketplaceUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed === RETIRED_OFFICIAL_PLUGIN_MARKETPLACE_URL) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.hostname === "cdn-zcode.z.ai" &&
      parsed.pathname.includes("/official-plugin/marketplace.json")
    );
  } catch {
    return false;
  }
}

/** Settings 三类资源发现共用；Bootstrap 单测与官方 definition 的 defaultEnabled 机械对照。 */
export const DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS: ReadonlySet<string> = new Set([
  "browser-use@tcode-plugins-official",
  "document-skills@tcode-plugins-official",
  ...OFFICIAL_OFFICE_PLUGIN_IDS,
  // node_repl 宿主：不进市场、不对用户露出，也不贡献任何 skill/command/subagent，但必须
  // 始终可用 —— node_repl 的注册门禁是「Browser Use 或 Computer Use 任一启用」，宿主自己
  // 不参与那个判断。Browser Use 默认开着，宿主若默认关就等于它上来就没有宿主。
  "node-repl-host@tcode-plugins-official",
  "skill-creator@tcode-plugins-official",
  "plugin-creator@tcode-plugins-official",
  "tcode-guide@tcode-plugins-official",
  // visualize（交互视图）随 UI 插件合入时 CLI 定义已标 defaultEnabled，但这里漏加，
  // Settings 会把它当成默认关闭，与 CLI 实际启用状态不一致。
  "visualize@tcode-plugins-official",
  // 电脑控制回退为默认关闭，故 computer-use 不在此名单内。
  // 该集合必须与 official-plugin-definitions.ts 里标了 defaultEnabled 的插件逐一对应，
  // bootstrap 的「Settings 默认启用集合与 CLI 的官方插件声明一致」单测机械对照两者。
]);

export const DEFAULT_PLUGIN_MARKETPLACES: DefaultPluginMarketplace[] = [
  {
    // TCode 官方唯一市场：只合并本地 seed 分片。不再登记远端 CDN source。
    id: TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
    name: TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
    description: "Official TCode plugins marketplace: built-in plugins bundled with TCode.",
    pluginCount: 0,
  },
];

/** 内网 Hub 托管的插件市场 id；必须与 Hub 市场清单的 name 一致。 */
export const TCODE_HUB_PLUGIN_MARKETPLACE_ID = "tcode-hub";

export const TCODE_HUB_PLUGIN_MARKETPLACE_PATH = "/marketplace/marketplace.json";

/**
 * Hub 市场的默认登记项。清单地址取决于客户端服务端点（可由环境变量覆盖），
 * 因此不放进静态的 DEFAULT_PLUGIN_MARKETPLACES，而是按端点在运行时生成。
 */
export function createHubPluginMarketplaceDefault(
  endpointOrigin: string,
): DefaultPluginMarketplace {
  return {
    id: TCODE_HUB_PLUGIN_MARKETPLACE_ID,
    source: `${endpointOrigin}${TCODE_HUB_PLUGIN_MARKETPLACE_PATH}`,
    name: TCODE_HUB_PLUGIN_MARKETPLACE_ID,
    description: "TCode Hub 内网插件市场：由管理员发布，内网用户可直接安装。",
    pluginCount: 0,
  };
}

// 商店「公开」分段：TCode 官方内置市场与内网 Hub 市场。两者都由启动时播种，不可移除。
export const PUBLIC_STORE_MARKETPLACE_IDS = [
  TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
  TCODE_HUB_PLUGIN_MARKETPLACE_ID,
] as const;

export function isPublicStoreMarketplaceId(id: string): boolean {
  return (PUBLIC_STORE_MARKETPLACE_IDS as readonly string[]).includes(id);
}
