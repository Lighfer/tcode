import type { OfficialPluginPreparation } from "./bundled-plugins.js";
import type { SessionControlBinding } from "@tcode/core/session-control";
import type {
  AgentTelemetryRuntimeOwner,
  AutomationPort,
  BrowserControlPort,
  ContextSourcePort,
  ExecutionPort,
  ExecutionShellSelection,
  FileSystemPort,
  HttpClientPort,
  McpToolCatalogPort,
  ImageProcessorPort,
  InputHistoryStorePort,
  LoggerFactory,
  McpPort,
  ModelSelection,
  OffPeakPort,
  PdfDocumentPort,
  PermissionBrokerPort,
  PluginDiscoveryPort,
  PluginPort,
  ProviderEndpointRoutingPort,
  SessionEventSink,
  SessionEventStorePort,
  SessionId,
  SessionMailboxPort,
  SessionStorePort,
  SkillPort,
  ToolArtifactStorePort,
  TopicResourcePort,
  TraceContext,
  UiLocale,
  WorkflowEvent,
  WorkspaceHookPolicy,
} from "@tcode/contracts";
import type {
  AgentRuntimeConfig,
  AgentRuntimeDeps,
  McpStartupPolicy,
  ProviderRuntimeHeadersPort,
  SessionRequestIdentityPort,
  WorkspaceHookPolicyProvider,
} from "@tcode/core";
import type { SubagentRuntimeConfig, TCodeToolExecResource } from "@tcode/shared";
import type { EffectiveModelSelectionResolver } from "@tcode/shared/model-selection";
import type { AiSdkModelAdapter } from "@tcode/adapters/model";
import type { McpConfigSourceRegistry, McpServerConfigResolver } from "@tcode/adapters/mcp";
import type { SkillCatalogSourceRegistry } from "@tcode/adapters/skills/catalog";
import type { ModelProviderSourceTitle } from "../model-config.js";
import type { NodeReplBrowserBroker } from "./node-repl-browser-broker.js";
import type { ProviderRegistryModelSource } from "./provider-registry-model-runtime.js";

export interface WorkspaceHookReviewHostContext {
  taskId: string;
  runId: string;
  workspaceLabel: string;
  remoteSessionId?: string;
}

/** 新 Session 可使用 Environment 默认选择；恢复 Session 允许保持未绑定，不补默认模型。 */
export type TCodeAppRuntimeConfigInput = AgentRuntimeConfig;

export interface TCodeAppOptions {
  /** 独立 CLI 的配置菜单编辑输入默认值；其他装配保留显式 Session 配置语义。 */
  modelSelectionMode?: "cli-default";
  /** 启动失败且清理仍失败时，将句柄交给现有进程资源 owner，供显式重试或退出收尾。 */
  onStartupCleanupFailed?: (
    handle: import("./startup-resource-close.js").StartupCleanupHandle,
  ) => void;
  /** 运行实例创建时固定的附加目录，供环境投影和能力发现使用。 */
  additionalDirectories?: readonly string[];
  /** 仅独立 TUI/headless 入口开启；不得由模型或项目配置指定。 */
  standaloneSessionControl?: boolean;
  /**
   * 会话所属 workspace 的对外 key（Hook Trust admission、审核 request 等）。
   * 缺省按远程 identity 优先、否则工作目录。
   */
  workspaceKey?: string;
  sessionId?: SessionId;
  resume?: boolean;
  version?: string;
  traceContext?: TraceContext;
  runtimeConfig?: TCodeAppRuntimeConfigInput;
  eventStore?: SessionEventStorePort;
  sessionStore?: SessionStorePort;
  sessionMailboxPort?: SessionMailboxPort;
  inputHistoryStore?: InputHistoryStorePort;
  modelAdapter?: AiSdkModelAdapter;
  /** Worker 进程拥有的 Registry；App 只借用，不负责释放。 */
  providerRegistry: ProviderRegistryModelSource;
  resolveEffectiveModelSelection?: EffectiveModelSelectionResolver;
  /** 新 Session 使用的 Environment 默认选择；仅在没有显式 runtime modelSelection 时参与初始化。 */
  configuredDefaultModelSelection?: ModelSelection;
  modelIoFullRetentionEnabled?: boolean;
  /** 同进程嵌入宿主可注入完整的 borrowed 进程级 Owner；Endpoint 配置不得覆盖它。 */
  telemetryOwner?: AgentTelemetryRuntimeOwner;
  /**
   * provider runtime headers 端口：主 runtime 每次调用报自己的会话；child runtime 一律向父
   * runtime 取派生实例。
   */
  providerRuntimeHeadersPort?: ProviderRuntimeHeadersPort;
  /** 回复语言来源：向 Host 读回复语言设置。只给主 runtime；没有 Host（TUI/headless）时缺省。 */
  readReplyLanguage?: AgentRuntimeDeps["readReplyLanguage"];
  /**
   * 会话级模型请求的归属端口（根会话 ID 与所属项目名）。仅由持有会话记录的宿主注入；
   * 独立 CLI / TUI 不注入，请求就不带归属头。child runtime 沿用父端口，不另行派生。
   */
  sessionRequestIdentityPort?: SessionRequestIdentityPort;
  loggerFactory?: LoggerFactory;
  officialPluginRoots?: string[];
  pluginStorageRoot?: string;
  /** 借用进程级插件准备状态；App 不负责关闭。 */
  pluginPreparation?: OfficialPluginPreparation;
  pluginDiscovery?: PluginPort;
  executionPort?: ExecutionPort;
  /** 资源遥测旁路；由协议宿主注入，主任务和 workflow 的执行适配器共用。 */
  onToolExecResource?: (sample: TCodeToolExecResource) => void;
  /** browser-use 控制端口；注入后 node_repl 的 agent.browsers.* 可用。缺省则不可用。 */
  browserControlPort?: BrowserControlPort;
  /** 可由协议宿主注入的进程级 node_repl Browser broker；缺省时 app 自建并拥有。 */
  nodeReplBrowserBroker?: NodeReplBrowserBroker;
  fileSystemPort?: FileSystemPort;
  httpClientPort?: HttpClientPort;
  imageProcessorPort?: ImageProcessorPort;
  pdfDocumentPort?: PdfDocumentPort;
  artifactStore?: ToolArtifactStorePort;
  contextSourcePort?: ContextSourcePort;
  skillPort?: SkillPort;
  mcpPort?: McpPort;
  /** protocol host 注入的进程级 catalog；不持有 live MCP client。 */
  mcpToolCatalogPort?: McpToolCatalogPort;
  /** protocol host 注入的进程级 MCP 配置源 registry；缺省时每个 app 各建一份私有配置源。 */
  mcpConfigSourceRegistry?: McpConfigSourceRegistry;
  /** protocol host 注入的进程级 Skill 实时目录 registry；缺省时每个 app 各建一份私有目录。 */
  skillCatalogSourceRegistry?: SkillCatalogSourceRegistry;
  /** MCP 启动策略，入口显式传入；缺省 blocking。交互入口传 background。 */
  mcpStartupPolicy?: McpStartupPolicy;
  /** 由宿主提供 per-app lease；产出的端口归 app 所有。 */
  mcpPortFactory?: (input: {
    workingDirectory?: string;
    resolveServerConfig?: McpServerConfigResolver;
  }) => McpPort;
  permissionBroker?: PermissionBrokerPort;
  eventSink?: SessionEventSink;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform | string;
  projectConfigPath?: string;
  skipUserConfig?: boolean;
  userConfigPath?: string;
  uiDetectedLocale?: string | null;
  uiLocale?: UiLocale;
  onWorkflowEvent?: (event: WorkflowEvent) => void | Promise<void>;
  /** 可信启动装配，不能从项目配置或模型输入填充。 */
  sessionControl?: SessionControlBinding;
  automationPort?: AutomationPort;
  offPeakPort?: OffPeakPort;
  /** 首次真实用户执行或 cold-resume fallback 时解析一次，之后由 app 生命周期缓存。 */
  resolveInitialBashShellSelection?: () => Promise<ExecutionShellSelection | undefined>;
  /** Trusted embedder policy; workspace/project files cannot populate this field. */
  workspaceHookPolicy?: WorkspaceHookPolicy;
  /** Protocol Host-owned provider shared by session Runtime and no-session Settings pretrust. */
  workspaceHookPolicyProvider?: WorkspaceHookPolicyProvider;
  /** Rollout gate; false keeps project Hooks hard-blocked and does not read Trust records. */
  workspaceHookTrustEnabled?: boolean;
  /** Presence means this owner Host supports the dedicated Workspace Hook review route. */
  workspaceHookReviewHost?: WorkspaceHookReviewHostContext;
  /**
   * stdio 协议模式的 agent 进程由 Electron host 拉起，模型服务需要看到 electron 来源。
   * 普通 CLI 不传，继续使用 cli 默认值。
   */
  sourceTitle?: ModelProviderSourceTitle;
  /** 本地 Host 源文档读取；无此能力时保持启动期配置。 */
  readSubagentRuntimeConfig?: (input: {
    signal: AbortSignal;
    traceContext: TraceContext;
  }) => Promise<SubagentRuntimeConfig>;
  providerEndpointRoutingPort?: ProviderEndpointRoutingPort;
  /** 仅协议宿主注入；普通 CLI 不加载内置 visualize 技能。 */
  includeVisualize?: boolean;
  topicResourcePort?: TopicResourcePort;
  pluginDiscoveryPort?: PluginDiscoveryPort;
}
