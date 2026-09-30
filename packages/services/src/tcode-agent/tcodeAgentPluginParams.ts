import type {
  TCodeAgentMcpServer,
  TCodeAutomationScheduleRule,
  TCodeMcpListMode,
  ModelSelection,
} from "@tcode/shared";

export interface TCodeAgentWorkspaceTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  /** 远程 workspace 的运行时会话身份；只用于隔离/路由，不能替代 workspacePath。 */
  remoteSessionId?: string;
}

export interface TCodeAgentPluginViewParams extends TCodeAgentWorkspaceTarget {
  configScope?: "user" | "workspace";
}

export interface TCodeAgentListMcpServerStatusesParams extends TCodeAgentWorkspaceTarget {
  mcpServers?: TCodeAgentMcpServer[];
  mode?: TCodeMcpListMode;
}

export interface TCodeAgentAddPluginMarketplaceParams extends TCodeAgentWorkspaceTarget {
  dryRun?: boolean;
  operationId?: string;
  source: string;
}

export interface TCodeAgentRemovePluginMarketplaceParams extends TCodeAgentWorkspaceTarget {
  marketplace: string;
}

export interface TCodeAgentUpdatePluginMarketplaceParams extends TCodeAgentWorkspaceTarget {
  marketplace?: string;
  operationId?: string;
}

export interface TCodeAgentInstallPluginParams extends TCodeAgentWorkspaceTarget {
  dryRun?: boolean;
  marketplace: string;
  operationId?: string;
  pluginName: string;
  scope?: "user" | "workspace";
}

export interface TCodeAgentCancelPluginOperationParams {
  operationId: string;
}

export interface TCodeAgentUninstallPluginParams extends TCodeAgentWorkspaceTarget {
  marketplace?: string;
  pluginId?: string;
  pluginName?: string;
  removeCache?: boolean;
}

export interface TCodeAgentUpdatePluginParams extends TCodeAgentWorkspaceTarget {
  pluginId?: string;
  marketplace?: string;
}

export interface TCodeAgentRestoreBuiltinPluginParams extends TCodeAgentWorkspaceTarget {
  pluginId: string;
}

export interface TCodeAgentConfigurePluginParams extends TCodeAgentWorkspaceTarget {
  clearOptionKeys?: string[];
  dryRun?: boolean;
  options: Record<string, unknown>;
  pluginId: string;
  scope?: "user" | "workspace";
}

export interface TCodeAgentResetPluginConfigParams extends TCodeAgentWorkspaceTarget {
  pluginId: string;
  scope?: "user" | "workspace";
}

export interface TCodeAgentValidatePluginParams extends TCodeAgentWorkspaceTarget {
  marketplace?: string;
  pluginName?: string;
  source?: string;
}

export interface TCodeAgentDescribePluginParams extends TCodeAgentWorkspaceTarget {
  marketplace: string;
  pluginName: string;
}

export interface TCodeAgentSetPluginEnabledParams extends TCodeAgentWorkspaceTarget {
  enabled: boolean;
  operationId?: string;
  pluginId: string;
  scope?: "user" | "workspace";
}

// Plugin 对话引用 catalog：
// 带 sessionId → session-owned 冻结 catalog（必须路由到持有该 session 的 workspace client）；
// 不带 → workspace 当前 catalog（新建草稿 Picker）。
export interface TCodeAgentPluginReferenceCatalogParams extends TCodeAgentWorkspaceTarget {
  sessionId?: string;
}

// Composer Skill catalog：与 Plugin 引用相同，以 sessionId 区分 workspace 当前目录和
// resident Session runtime 快照；不参与 Settings 管理目录。
export interface TCodeAgentSkillReferenceCatalogParams extends TCodeAgentWorkspaceTarget {
  sessionId?: string;
}
export interface TCodeAgentResolveSuggestedPluginReferenceParams extends TCodeAgentWorkspaceTarget {
  stableId: string;
  operationId: string;
  clientMode: "desktop-continuous" | "web-remote-replayable";
  deliveryKind: "desktop-continuous" | "web-remote-replayable";
}

// ---- 定时任务(automation)管理参数 ----

export interface TCodeAgentCreateAutomationParams extends TCodeAgentWorkspaceTarget {
  title: string;
  cronExpr: string;
  relativeDelayMinutes?: number;
  prompt: string;
  modelSelection?: ModelSelection;
  mode?: string;
  recurring?: boolean;
  maxRuns?: number;
  endAt?: number;
  scheduleRule?: TCodeAutomationScheduleRule;
}

export interface TCodeAgentUpdateAutomationParams extends TCodeAgentWorkspaceTarget {
  automationId: string;
  title?: string;
  cronExpr?: string;
  prompt?: string;
  modelSelection?: ModelSelection | null;
  mode?: string | null;
  recurring?: boolean;
  maxRuns?: number | null;
  endAt?: number | null;
  scheduleRule?: TCodeAutomationScheduleRule | null;
  scheduleEditedByUser?: boolean;
}

export interface TCodeAgentAutomationIdParams extends TCodeAgentWorkspaceTarget {
  automationId: string;
}

export interface TCodeAgentSetAutomationEnabledParams extends TCodeAgentWorkspaceTarget {
  automationId: string;
  enabled: boolean;
}

export interface TCodeAgentDeleteAutomationRunParams extends TCodeAgentWorkspaceTarget {
  runId: string;
}
