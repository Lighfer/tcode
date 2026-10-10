import { TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID } from "@tcode/shared";

const INTERNAL_NODE_REPL_HOST_ID = `node-repl-host@${TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID}`;

/**
 * 商店会从完整运行清单补齐目录外插件，内部宿主因此曾被当作普通插件展示。
 * 只过滤用户界面的完整官方 ID，保留运行依赖以及个人来源中的同名插件。
 */
export function isUserFacingPlugin(plugin: { id: string }): boolean {
  return plugin.id !== INTERNAL_NODE_REPL_HOST_ID;
}
