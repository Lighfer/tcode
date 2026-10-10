import { createHash } from "node:crypto";
import { z } from "zod";
import { PLUGIN_NAME_PATTERN } from "./pluginArchive.js";
import type { PluginListing } from "../store/plugins.js";

export const OFFICIAL_MARKETPLACE_URL =
  "https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json";
const OFFICIAL_ORIGIN = new URL(OFFICIAL_MARKETPLACE_URL).origin;
export const OFFICIAL_ARCHIVE_PREFIX = "/marketplace/official";
export const OFFICIAL_ASSET_PREFIX = "/marketplace/official-assets";

export interface OfficialMirrorPlugin {
  name: string;
  version: string;
  sha256: string;
  sourceUrl: string;
  archivePath?: string;
  listing: PluginListing;
  media: Record<string, string>;
}

export interface OfficialMirrorStatus {
  enabled: boolean;
  refreshedAt: number | null;
  plugins: { name: string; version: string; sha256: string; cached: boolean; hidden: boolean }[];
}

export interface OfficialMirrorManifestEntry extends PluginListing {
  name: string;
  version: string;
  source: { source: "url"; type: "zip"; url: string; sha256: string; path?: string };
  icon?: string;
  heroImage?: string;
}

const sourceSchema = z.object({
  source: z.literal("url"),
  type: z.literal("zip"),
  url: z.string().max(2048),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  path: z.string().max(256).optional(),
});
const pluginSchema = z
  .object({
    name: z.string().regex(PLUGIN_NAME_PATTERN),
    version: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u),
    source: sourceSchema,
  })
  .passthrough();

function safePath(path: string): boolean {
  return path.split("/").every((part) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(part));
}

function text(value: unknown, max = 4000): string | undefined {
  return typeof value === "string" && value.trim() && value.length <= max ? value : undefined;
}

function localized(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, item]) => /^[a-zA-Z-]{2,20}$/u.test(key) && text(item) !== undefined,
    ),
  );
}

function mediaUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if (url.origin !== OFFICIAL_ORIGIN || url.username || url.password || url.search || url.hash)
      return undefined;
    const path = url.pathname.replace("/zcode/official-plugin/assets/", "");
    if (
      !url.pathname.startsWith("/zcode/official-plugin/assets/") ||
      !safePath(path) ||
      !/\.(?:png|jpg|jpeg|webp|ico)$/u.test(path) ||
      url.href !== value
    )
      return undefined;
    return value;
  } catch {
    return undefined;
  }
}

/** 固定源目录只转成可镜像的展示数据；不会把上游任意 URL 交给客户端。 */
export function parseOfficialMarketplace(value: unknown): OfficialMirrorPlugin[] {
  const catalog = z.object({ plugins: z.array(z.unknown()).max(1000) }).parse(value);
  const names = new Set<string>();
  const plugins: OfficialMirrorPlugin[] = [];
  for (const raw of catalog.plugins) {
    if (
      raw &&
      typeof raw === "object" &&
      (raw as Record<string, unknown>).requiresPaidPlan === true
    )
      continue;
    const plugin = pluginSchema.parse(raw);
    const expectedUrl = `${OFFICIAL_ORIGIN}/zcode/official-plugin/plugins/${plugin.name}/${plugin.version}/plugin.zip`;
    if (
      plugin.source.url !== expectedUrl ||
      names.has(plugin.name) ||
      (plugin.source.path !== undefined && !safePath(plugin.source.path))
    )
      throw new Error("官方插件目录包含重复名称或不允许的制品路径");
    names.add(plugin.name);
    const author = plugin.author;
    const authorName =
      typeof author === "string"
        ? text(author, 120)
        : author && typeof author === "object"
          ? text((author as Record<string, unknown>).name, 120)
          : undefined;
    const listing: PluginListing = {};
    for (const key of ["displayName", "description", "category"])
      if (text(plugin[key]) !== undefined) listing[key] = plugin[key];
    for (const key of ["displayName_i18n", "description_i18n"])
      if (localized(plugin[key])) listing[key] = localized(plugin[key]);
    if (authorName) listing.author = { name: authorName };
    if (Array.isArray(plugin.keywords))
      listing.tags = plugin.keywords.filter((item) => text(item, 120) !== undefined).slice(0, 32);
    if (Array.isArray(plugin.examplePrompts))
      listing.examplePrompts = plugin.examplePrompts
        .filter((item) => text(item, 2000) !== undefined)
        .slice(0, 20);
    const media = Object.fromEntries(
      ["icon", "heroImage"].flatMap((key) => {
        const url = mediaUrl(plugin[key]);
        return url ? [[key, url]] : [];
      }),
    );
    plugins.push({
      name: plugin.name,
      version: plugin.version,
      sha256: plugin.source.sha256,
      sourceUrl: expectedUrl,
      archivePath: plugin.source.path,
      listing,
      media,
    });
  }
  return plugins;
}

export function officialAssetId(url: string): string {
  return `${createHash("sha256").update(url).digest("hex")}.${url.split(".").at(-1)}`;
}

export function buildOfficialMirrorEntry(
  plugin: OfficialMirrorPlugin,
  origin: string,
): OfficialMirrorManifestEntry {
  return {
    ...plugin.listing,
    name: plugin.name,
    version: plugin.version,
    ...Object.fromEntries(
      Object.entries(plugin.media).map(([key, url]) => [
        key,
        `${origin}${OFFICIAL_ASSET_PREFIX}/${officialAssetId(url)}`,
      ]),
    ),
    source: {
      source: "url",
      type: "zip",
      url: `${origin}${OFFICIAL_ARCHIVE_PREFIX}/${plugin.name}/${plugin.sha256}.zip`,
      sha256: plugin.sha256,
      ...(plugin.archivePath ? { path: plugin.archivePath } : {}),
    },
  };
}
