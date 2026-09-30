import { toStaticApiPath } from "../lib/updatePath.js";
import { request, upload } from "./client.js";
import type {
  CatalogPublishResult,
  CatalogState,
  ConfigState,
  HubOverview,
  PluginEntry,
  ProviderPresetEntry,
  ProviderPresetPayload,
  SceneEntry,
  ShareEntry,
  StaticListing,
  UploadedStaticFile,
} from "./types.js";

type Overrides = { overrides: Record<string, unknown> };
type ProgressHandler = (fraction: number) => void;

function pluginQuery(archivePath: string, category: string): string {
  const query = new URLSearchParams();
  if (archivePath.trim()) query.set("path", archivePath.trim());
  if (category.trim()) query.set("category", category.trim());
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** 管理接口的类型化入口：页面只经由它访问 Hub，不直接拼接请求。 */
export const api = {
  session: () => request<{ authenticated: boolean }>("GET", "/session"),
  login: (token: string) => request<{ expiresAt: number }>("POST", "/session", { json: { token } }),
  logout: () => request<{ loggedOut: boolean }>("DELETE", "/session"),

  overview: () => request<HubOverview>("GET", "/overview"),

  config: () => request<ConfigState>("GET", "/config"),
  setConfig: (key: string, value: unknown) =>
    request<Overrides>("PUT", `/config/${encodeURIComponent(key)}`, { json: { value } }),
  unsetConfig: (key: string) => request<Overrides>("DELETE", `/config/${encodeURIComponent(key)}`),

  scenes: () => request<{ scenes: SceneEntry[] }>("GET", "/scenes"),
  replaceScenes: (payload: unknown) =>
    request<{ count: number }>("PUT", "/scenes", { json: payload }),

  providerPresets: () => request<{ presets: ProviderPresetEntry[] }>("GET", "/provider-presets"),
  createProviderPreset: (payload: ProviderPresetPayload) =>
    request<{ preset: ProviderPresetEntry }>("POST", "/provider-presets", { json: payload }),
  updateProviderPreset: (id: string, payload: ProviderPresetPayload) =>
    request<{ preset: ProviderPresetEntry }>("PUT", `/provider-presets/${encodeURIComponent(id)}`, {
      json: payload,
    }),
  deleteProviderPreset: (id: string) =>
    request<{ removed: boolean }>("DELETE", `/provider-presets/${encodeURIComponent(id)}`),

  plugins: () => request<{ plugins: PluginEntry[] }>("GET", "/plugins"),
  publishPlugin: (
    file: File,
    options: { archivePath: string; category: string },
    onProgress: ProgressHandler,
  ) =>
    upload<{ plugin: PluginEntry }>(
      "POST",
      `/plugins${pluginQuery(options.archivePath, options.category)}`,
      file,
      onProgress,
    ),
  removePlugin: (name: string) =>
    request<{ removed: boolean }>("DELETE", `/plugins/${encodeURIComponent(name)}`),

  catalog: () => request<CatalogState>("GET", "/catalog"),
  publishCatalog: (text: string) => request<CatalogPublishResult>("PUT", "/catalog", { text }),
  removeCatalog: () => request<{ removed: boolean }>("DELETE", "/catalog"),

  shares: () => request<{ shares: ShareEntry[] }>("GET", "/shares"),
  revokeShare: (code: string) =>
    request<{ removed: boolean }>("DELETE", `/shares/${encodeURIComponent(code)}`),
  purgeShares: () => request<{ purged: number }>("POST", "/shares/gc"),

  staticFiles: () => request<StaticListing>("GET", "/static"),
  uploadStaticFile: (path: string, file: File, onProgress: ProgressHandler) =>
    upload<UploadedStaticFile>("PUT", toStaticApiPath(path), file, onProgress),
  deleteStaticFile: (path: string) =>
    request<{ removed: boolean }>("DELETE", toStaticApiPath(path)),
};
