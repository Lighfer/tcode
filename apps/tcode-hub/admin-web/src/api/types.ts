/** 管理接口的响应结构，与 Hub 的 `/admin/api/*` 保持一致。 */
import type { PresetModelSettings } from "../../../src/contract.js";

export type {
  HubTerminalInfo as TerminalEntry,
  HubMessageView as MessageEntry,
  PublishHubMessageInput as MessagePayload,
  HubModelVersion as ModelVersion,
} from "../../../src/contract.js";

export interface HubOverview {
  dataDir: string;
  staticDir: string;
  database: { path: string; schemaVersion: number };
  runtime: { hubVersion?: string; nodeVersion: string; uptimeSeconds: number };
  counts: {
    scenes: number;
    providerPresets: number;
    plugins: number;
    shares: number;
    configOverrides: number;
  };
  updateMetadataFiles: string[];
  landingPageDeployed: boolean;
  adminEnabled: boolean;
  adminPageDeployed: boolean;
  maxUploadBytes: number;
  publicUrl: string | null;
}

export interface ConfigState {
  defaults: Record<string, unknown>;
  overrides: Record<string, unknown>;
}

export interface SceneEntry {
  namespace: string;
  scene: string;
  options: Record<string, unknown>;
  created_at?: number;
  updated_at?: number;
}

export type ProviderPresetApiType =
  | "openai-chat-completions"
  | "openai-responses"
  | "anthropic-messages";

/** 管理接口不返回 Key 明文：只给出是否已设置与脱敏提示。 */
export interface ProviderPresetEntry {
  id: string;
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
  modelSettings?: Record<string, PresetModelSettings>;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  createdAt: number;
  updatedAt: number;
}

/** `apiKey` 缺省表示保持原值（创建时为不设置），`null` 表示清除。 */
export interface ProviderPresetPayload {
  name: string;
  apiType: ProviderPresetApiType;
  baseUrl: string;
  modelIds: string[];
  defaultModelId: string;
  apiKey?: string | null;
  modelSettings?: Record<string, PresetModelSettings>;
}

export interface PluginEntry {
  name: string;
  version: string;
  sha256: string;
  size: number;
  archivePath: string | null;
  category: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ShareAccessMode = "private" | "public_readonly" | "public_importable";

export interface ShareEntry {
  code: string;
  title: string;
  accessMode: ShareAccessMode;
  uploadedArtifacts: number;
  createdAt: number;
  expiresAt: number;
  ownerPrefix: string;
}

export interface StaticFileEntry {
  path: string;
  size: number;
  modifiedAt: number;
}

export interface StaticListing {
  files: StaticFileEntry[];
  truncated: boolean;
}

export interface UploadedStaticFile {
  path: string;
  size: number;
  sha512: string;
}
export type { OfficialMirrorStatus } from "../../../src/contract.js";
export type { SaveSceneItemInput } from "../../../src/contract.js";
