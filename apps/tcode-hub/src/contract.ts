/**
 * tcode-hub 公开契约：运行配置、运行时依赖与管理命令的类型。
 * HTTP 接口的线上约定见 hub.spec.md；这里只导出进程内可复用的类型，实现细节留在模块内部。
 */
export type { CliCommand } from "./cli/command.js";
export type { HubConfig, HubPaths, ShareLimits } from "./config.js";
export type { HubContext } from "./context.js";
export type { HubModelConfigSnapshot } from "./store/providerPresets.js";
export type { PresetModelSettings } from "./store/providerPresetInput.js";
export type { ControlSyncInput } from "./control/controlInput.js";
export type { ControlSyncReply, HubModelVersion } from "./control/hubControl.js";
export type { HubMessage, HubMessageView, PublishHubMessageInput } from "./store/hubMessages.js";
export type {
  HubTerminalInfo,
  TerminalRemovalSummary,
  TerminalSyncInput,
} from "./store/terminals.js";
export type { ProbeKind, ProbeModel, ProbeResult } from "./admin/providerProbe.js";
export type { UsageMetrics, UsageGroupRow } from "./usage/usageQuery.js";
export type { UsageGroup, UsageQuery } from "./usage/usageInput.js";
export type HubUsageView = ReturnType<import("./usage/clientUsage.js").ClientUsageStore["query"]>;
export type { OfficialMirrorStatus } from "./marketplace/officialMirrorCatalog.js";
export type { SceneConfig, SaveSceneItemInput } from "./store/scenes.js";
export {
  isPersonalClientConfigKey,
  isUnpublishedClientConfigKey,
} from "./store/clientConfigInput.js";
export {
  parseSharedHelpConfig,
  parseSharedMarketOrder,
  parseSharedUiRecommendations,
} from "./store/sharedClientConfigInput.js";
export type { SharedHelpConfig, SharedMarketOrder } from "./store/sharedClientConfigInput.js";
export type {
  HubSkillManifest,
  HubSkillListing,
  HubSkillMarketView,
} from "@tcode/shared/hub-skills";
