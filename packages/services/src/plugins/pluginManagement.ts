// 平台能力面收敛：设置页「插件管理」的薄服务接口。
//
// 背景：pluginManagementStore / usePluginUninstall 过去直接注入 ITCodeAgentService，
// UI 层因此散布 13 个 plugins/* 旧协议词的消费点。收敛为独立薄 service 后，UI 只依赖
// 本接口；plugins/* 词表的 host 侧消费点收拢到 pluginManagementService 一处（插件的
// 事实源在 tcode-cli 进程，服务实现仍经 agent 协议往返——plugins 词表的收口归属
// 插件能力面自身的协议演进，不在会话 v4 词表范围内）。
// 注意与既有 IPluginsService（已 retired 的 marketplace pluginStore 通道）区分：
// 那套接口按 pluginName+marketplace 寻址且方法语义过时，不复用避免签名冲突。
import type { Event } from "@tcode/rpc";
import type {
  TCodePluginOperationProgressNotification,
  TCodePluginsConfigureResult,
  TCodePluginsCancelOperationResult,
  TCodePluginsDescribeResult,
  TCodePluginsInstallResult,
  TCodePluginsListResult,
  TCodePluginsMarketplaceMutationResult,
  TCodePluginsOverviewResult,
  TCodePluginsReferenceCatalogResult,
  TCodePluginsRestoreBuiltinResult,
  TCodePluginsSetEnabledResult,
  TCodePluginsWorkspaceTrustResult,
  TCodePluginsUninstallResult,
  TCodePluginsValidateResult,
} from "@tcode/shared";
import { ServiceChannels } from "@tcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
import type {
  TCodeAgentAddPluginMarketplaceParams,
  TCodeAgentConfigurePluginParams,
  TCodeAgentCancelPluginOperationParams,
  TCodeAgentDescribePluginParams,
  TCodeAgentInstallPluginParams,
  TCodeAgentPluginReferenceCatalogParams,
  TCodeAgentResolveSuggestedPluginReferenceParams,
  TCodeAgentResetPluginConfigParams,
  TCodeAgentPluginViewParams,
  TCodeAgentRemovePluginMarketplaceParams,
  TCodeAgentRestoreBuiltinPluginParams,
  TCodeAgentSetPluginEnabledParams,
  TCodeAgentSetWorkspacePluginTrustParams,
  TCodeAgentUninstallPluginParams,
  TCodeAgentUpdatePluginMarketplaceParams,
  TCodeAgentUpdatePluginParams,
  TCodeAgentValidatePluginParams,
} from "../tcode-agent/tcodeAgentPluginParams.js";

export interface IPluginManagementService {
  listPlugins(params: TCodeAgentPluginViewParams): Promise<TCodePluginsListResult>;
  /**
   * Plugin 对话引用 catalog：
   * 带 sessionId → session-owned 冻结 catalog；不带 → workspace 当前 catalog。
   * 实现路由到 workspace 级 agent client，不走插件管理独立进程。
   */
  getPluginReferenceCatalog(
    params: TCodeAgentPluginReferenceCatalogParams,
  ): Promise<TCodePluginsReferenceCatalogResult>;
  resolveSuggestedPluginReference(
    params: TCodeAgentResolveSuggestedPluginReferenceParams,
  ): Promise<import("@tcode/shared").TCodePluginsResolveSuggestedReferenceResult>;
  onDynamicPluginOperationProgress(
    operationId: string,
  ): Event<TCodePluginOperationProgressNotification>;
  getPluginsOverview(params: TCodeAgentPluginViewParams): Promise<TCodePluginsOverviewResult>;
  addPluginMarketplace(
    params: TCodeAgentAddPluginMarketplaceParams,
  ): Promise<TCodePluginsMarketplaceMutationResult>;
  removePluginMarketplace(
    params: TCodeAgentRemovePluginMarketplaceParams,
  ): Promise<TCodePluginsMarketplaceMutationResult>;
  updatePluginMarketplace(
    params: TCodeAgentUpdatePluginMarketplaceParams,
  ): Promise<TCodePluginsMarketplaceMutationResult>;
  installPlugin(params: TCodeAgentInstallPluginParams): Promise<TCodePluginsInstallResult>;
  cancelPluginOperation(
    params: TCodeAgentCancelPluginOperationParams,
  ): Promise<TCodePluginsCancelOperationResult>;
  uninstallPlugin(params: TCodeAgentUninstallPluginParams): Promise<TCodePluginsUninstallResult>;
  updatePlugin(params: TCodeAgentUpdatePluginParams): Promise<TCodePluginsInstallResult>;
  restoreBuiltinPlugin(
    params: TCodeAgentRestoreBuiltinPluginParams,
  ): Promise<TCodePluginsRestoreBuiltinResult>;
  configurePlugin(params: TCodeAgentConfigurePluginParams): Promise<TCodePluginsConfigureResult>;
  resetPluginConfig(
    params: TCodeAgentResetPluginConfigParams,
  ): Promise<TCodePluginsConfigureResult>;
  validatePlugin(params: TCodeAgentValidatePluginParams): Promise<TCodePluginsValidateResult>;
  describePlugin(params: TCodeAgentDescribePluginParams): Promise<TCodePluginsDescribeResult>;
  setPluginEnabled(params: TCodeAgentSetPluginEnabledParams): Promise<TCodePluginsSetEnabledResult>;
  /** 信任项目目录插件：只写目标 Host 的用户域记录，对之后新建的会话生效。 */
  setWorkspacePluginTrust(
    params: TCodeAgentSetWorkspacePluginTrustParams,
  ): Promise<TCodePluginsWorkspaceTrustResult>;
}

export const IPluginManagementService = createServiceDescriptor<IPluginManagementService>(
  ServiceChannels.PluginManagement,
);
