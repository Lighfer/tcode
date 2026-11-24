/** 管理接口的响应结构，与 Hub 的 `/admin/api/*` 保持一致。 */
import type { HubSkillListing } from "@tcode/shared/hub-skills";
import type { PresetModelSettings, TerminalRemovalSummary } from "../../../src/contract.js";

export type {
  HubTerminalInfo as TerminalEntry,
  HubMessageView as MessageEntry,
  PublishHubMessageInput as MessagePayload,
  HubModelVersion as ModelVersion,
  ProbeKind,
  ProbeModel,
  ProbeResult,
} from "../../../src/contract.js";

/** 删除或清理终端的结果；`dryRun` 为 true 时数量是预览，没有改动任何数据。 */
export interface TerminalRemovalResult extends TerminalRemovalSummary {
  dryRun: boolean;
}

/** 探测上游模型服务的请求：地址与协议取自表单，未输入 Key 时可指定已保存配置沿用其 Key。 */
export interface ProviderProbePayload {
  apiType: ProviderPresetApiType;
  baseUrl: string;
  apiKey?: string;
  presetId?: string;
}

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
  /** 设备端软撤销时间戳（毫秒）；未撤销为 null。 */
  revokedAt: number | null;
  ownerPrefix: string;
  /** 创建分享时记录的发布者连接 IP；升级前的分享为 null。 */
  publisherIp: string | null;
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

/** 技能市场：已发布、待发布、官方来源与准备任务。 */
export interface SkillsView {
  skills: HubSkillListing[];
  drafts: HubSkillListing[];
  sources: {
    id: string;
    name: string;
    description: string;
    repository: string;
    runtime: string;
  }[];
  jobs: { id: string; status: string; stage: string; error?: string }[];
}
