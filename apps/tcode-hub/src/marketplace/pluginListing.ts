import type { PluginListing } from "../store/plugins.js";

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readStringMap(value: unknown): Record<string, string> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** author 兼容字符串与 { name, url } 两种写法，统一为对象形式。 */
function readAuthor(value: unknown): { name?: string; url?: string } | undefined {
  if (typeof value === "string") {
    const name = readString(value);
    return name ? { name } : undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const authorName = readString((value as Record<string, unknown>).name);
  const authorUrl = readString((value as Record<string, unknown>).url);
  if (!authorName && !authorUrl) return undefined;
  return {
    ...(authorName ? { name: authorName } : {}),
    ...(authorUrl ? { url: authorUrl } : {}),
  };
}

/**
 * 从插件清单抽取商店展示字段。只挑选客户端商店会读取的字段，
 * 不把插件清单的其余内容（钩子、MCP 配置等）带进公开的市场清单。
 */
export function extractPluginListing(manifest: Record<string, unknown>): PluginListing {
  const tags = Array.isArray(manifest.keywords)
    ? manifest.keywords.filter(
        (item): item is string => typeof item === "string" && item.trim() !== "",
      )
    : [];
  const candidates: PluginListing = {
    description: readString(manifest.description),
    author: readAuthor(manifest.author),
    homepage: readString(manifest.homepage),
    tags: tags.length > 0 ? tags : undefined,
    displayName: readString(manifest.displayName),
    displayName_i18n: readStringMap(manifest.displayName_i18n),
    description_i18n: readStringMap(manifest.description_i18n),
  };
  return Object.fromEntries(Object.entries(candidates).filter(([, value]) => value !== undefined));
}
