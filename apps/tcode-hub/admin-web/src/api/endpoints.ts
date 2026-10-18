import { toStaticApiPath } from "../lib/updatePath.js";
import { request, upload } from "./client.js";
import type {
  ConfigState,
  HubOverview,
  TerminalEntry,
  MessageEntry,
  MessagePayload,
  ModelVersion,
  PluginEntry,
  OfficialMirrorStatus,
  ProbeResult,
  ProviderPresetEntry,
  ProviderPresetPayload,
  ProviderProbePayload,
  SceneEntry,
  SaveSceneItemInput,
  ShareEntry,
  SkillsView,
  StaticListing,
  TerminalRemovalResult,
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
  skills: () => request<SkillsView>("GET", "/skills"),

  prepareSkill: (id: string) => request("POST", "/skills/prepare/" + encodeURIComponent(id)),
  publishSkill: (id: string, sha256: string) =>
    request("POST", "/skills/" + encodeURIComponent(id) + "/publish", {
      json: { sha256, verified: true },
    }),
  removeSkill: (id: string) => request("DELETE", "/skills/" + encodeURIComponent(id)),
  uploadSkill: (file: File, onProgress: ProgressHandler) =>
    upload("POST", "/skills/upload", file, onProgress),
  session: () => request<{ authenticated: boolean }>("GET", "/session"),
  login: (token: string) => request<{ expiresAt: null }>("POST", "/session", { json: { token } }),
  logout: () => request<{ loggedOut: boolean }>("DELETE", "/session"),

  overview: () => request<HubOverview>("GET", "/overview"),
  ipUsers: () =>
    request<{ available: boolean; users: Record<string, string[]> }>("GET", "/ip-users"),
  usage: (query: URLSearchParams) =>
    request<import("../../../src/contract.js").HubUsageView & { terminals: TerminalEntry[] }>(
      "GET",
      "/usage?" + query.toString(),
    ),
  terminals: () =>
    request<{ terminals: TerminalEntry[]; modelVersion: ModelVersion }>("GET", "/terminals"),
  removeTerminals: (ids: readonly string[], dryRun: boolean) =>
    request<TerminalRemovalResult>("POST", "/terminals/delete", { json: { ids, dryRun } }),
  cleanupTerminals: (offlineDays: number, dryRun: boolean) =>
    request<TerminalRemovalResult>("POST", "/terminals/cleanup", {
      json: { offlineDays, dryRun },
    }),
  messages: () => request<{ messages: MessageEntry[] }>("GET", "/messages"),
  publishMessage: (payload: MessagePayload) =>
    request<{ message: MessageEntry }>("POST", "/messages", { json: payload }),

  config: () => request<ConfigState>("GET", "/config"),
  sharedConfigOptions: () =>
    request<{ plugins: Array<{ id: string; name: string; category: string }> }>(
      "GET",
      "/config/options",
    ),
  mergeConfig: (overrides: Record<string, unknown>) =>
    request<Overrides>("PUT", "/config", { json: { overrides } }),
  setConfig: (key: string, value: unknown) =>
    request<Overrides>("PUT", `/config/${encodeURIComponent(key)}`, { json: { value } }),
  unsetConfig: (key: string) => request<Overrides>("DELETE", `/config/${encodeURIComponent(key)}`),

  scenes: () => request<{ scenes: SceneEntry[] }>("GET", "/scenes"),
  saveScene: (payload: SaveSceneItemInput) =>
    request<{ scene: SceneEntry }>("POST", "/scenes/item", { json: payload }),
  removeScene: (scene: SceneEntry) =>
    request<{ removed: boolean }>(
      "DELETE",
      `/scenes/${encodeURIComponent(scene.namespace)}/${encodeURIComponent(scene.scene)}`,
      { json: { expectedUpdatedAt: scene.updated_at } },
    ),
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
  probeProvider: (payload: ProviderProbePayload) =>
    request<ProbeResult>("POST", "/provider-presets/probe", { json: payload }),

  plugins: () => request<{ plugins: PluginEntry[] }>("GET", "/plugins"),
  pluginMirror: () => request<OfficialMirrorStatus>("GET", "/plugin-mirror"),
  setPluginMirror: (enabled: boolean) =>
    request<OfficialMirrorStatus>("PUT", "/plugin-mirror", { json: { enabled } }),
  refreshPluginMirror: () => request<OfficialMirrorStatus>("POST", "/plugin-mirror/refresh"),
  setMirroredPluginHidden: (name: string, hidden: boolean) =>
    request<OfficialMirrorStatus>("PUT", `/plugin-mirror/plugins/${encodeURIComponent(name)}`, {
      json: { hidden },
    }),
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
