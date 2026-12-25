import type {
  ModelSelection,
  TCodeAgentMcpServer,
  TCodeAutomationScheduleRule,
  TCodeMcpListMode,
} from "@tcode/shared";
import type { McpAppsAppToolCallResult, McpAppsAppToolDescriptor } from "@tcode/shared/mcp-apps";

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

/** 信任或撤销项目 `plugins.dirs` 声明的目录插件（docs/plugins/workspace-plugin-dir-trust.md）。 */
export interface TCodeAgentSetWorkspacePluginTrustParams extends TCodeAgentWorkspaceTarget {
  pluginRoot: string;
  declarationDigest: string;
  trusted: boolean;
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

/** 插件 UI：UI 发起的 `ui://` 资源读取。 */
export interface TCodeAgentReadMcpResourceParams extends TCodeAgentWorkspaceTarget {
  instance: import("@tcode/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  uri: string;
}

/** 插件 UI 页面发起的 `resources/read`；参数与 readMcpResource 同形，结果受 8 MiB 与 mimeType 白名单约束。 */
export type TCodeAgentReadMcpResourceForUiParams = TCodeAgentReadMcpResourceParams;

/** 插件 UI：UI 回调本插件工具；不进审批流，归属由 agent 侧 catalog fail closed。 */
export interface TCodeAgentCallMcpToolForUiParams extends TCodeAgentWorkspaceTarget {
  instance: import("@tcode/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  toolName: string;
  arguments?: Record<string, unknown>;
  /** 宿主生成的调用 id，配合 cancelMcpToolCallForUi。 */
  callId: string;
}
/** 插件 UI 页面发起的 resources/list、resources/templates/list、subscribe、unsubscribe。 */
export interface TCodeAgentListMcpResourcesForUiParams extends TCodeAgentWorkspaceTarget {
  instance: import("@tcode/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  cursor?: string;
}
/** App-Provided Tools：实例身份 = 会话 + 沙箱作用域 + 代际。 */
export interface TCodeAgentAppToolInstanceForUiParams extends TCodeAgentWorkspaceTarget {
  instance: import("@tcode/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  scopeId: string;
  generation: number;
}
export interface TCodeAgentRegisterAppToolsForUiParams extends TCodeAgentAppToolInstanceForUiParams {
  tools: McpAppsAppToolDescriptor[];
}
export interface TCodeAgentAppToolCallForUiParams extends TCodeAgentAppToolInstanceForUiParams {
  callId: string;
}
export interface TCodeAgentResolveAppToolCallForUiParams extends TCodeAgentAppToolCallForUiParams {
  result?: McpAppsAppToolCallResult;
  error?: { message: string };
}
export interface TCodeAgentMcpResourceSubscriptionForUiParams extends TCodeAgentWorkspaceTarget {
  instance: import("@tcode/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  scopeId: string;
  generation: number;
  uri: string;
}
export interface TCodeAgentCancelMcpToolCallForUiParams extends TCodeAgentWorkspaceTarget {
  instance: import("@tcode/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  callId: string;
}
export interface TCodeAgentResolveSuggestedPluginReferenceParams extends TCodeAgentWorkspaceTarget {
  stableId: string;
  operationId: string;
  clientMode: "desktop-continuous" | "web-remote-replayable";
  deliveryKind: "desktop-continuous" | "web-remote-replayable";
}

// ---- 定时任务(automation)管理参数 ----

export interface TCodeAgentCreateAutomationParams extends TCodeAgentWorkspaceTarget {
  /** GUI 明确选择的逻辑项目；会话工具的归属由 Host 读取父任务注入。 */
  projectId?: string | null;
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
