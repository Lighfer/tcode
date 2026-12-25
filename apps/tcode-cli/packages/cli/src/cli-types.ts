import type { TuiReadClipboardImage, TuiWriteClipboardText } from "@tcode/tui";
import type { UiLocale } from "@tcode/i18n";
import type { CollaborationMode, Logger } from "@tcode/contracts";
import type {
  createManagedCdpBrowserRuntime,
  ManagedCdpBrowserRuntimeOptions,
} from "@tcode/adapters/browser";
import type {
  createDefaultProviderEndpointRoutingPort,
  createModelAdapter,
  createTCodeApp,
  CreateDefaultProviderEndpointRoutingPortOptions,
  CreateModelAdapterOptions,
  configureCodingPlanApiKey,
  ConfigureCodingPlanApiKeyOptions,
  inspectTCodeSkill,
  inspectWorkspaceHookTrust,
  grantWorkspaceHookTrust,
  revokeWorkspaceHookTrustCli,
  inspectTCodeCustomCommand,
  InspectTCodeCustomCommandOptions,
  InspectTCodeSkillOptions,
  loginTCodeCli,
  loginBigmodelCodingPlan,
  LoginBigmodelCodingPlanOptions,
  LoginTCodeCliOptions,
  listTCodeCustomCommands,
  ListTCodeCustomCommandsOptions,
  loadTCodeCustomCommand,
  listTCodeSessions,
  listTCodeSkills,
  ListTCodeSessionsOptions,
  ListTCodeSkillsOptions,
  logoutTCodeCli,
  LogoutTCodeCliOptions,
  resolveLatestSession,
  ResolveLatestSessionOptions,
  RunTCodeProtocolAgentOptions,
  prepareTCodeTelemetryEnv,
  startProcessProviderRegistryRuntime,
  shutdownTCodeTelemetry,
  TCodeAppOptions,
} from "@tcode/bootstrap";
import type { CliEnv, DotenvLoadResult, LoadCliDotenvOptions } from "./env.js";
import type { PluginsCommandOverrides } from "./plugins-command.js";
import type { CliShutdownProcess } from "./shutdown.js";
import type { resolveWorkspaceGitBranch } from "./tui-workspace-git.js";

export type BootstrapModule = typeof import("@tcode/bootstrap");

export interface RunDependencies extends PluginsCommandOverrides {
  migrateStorage?: () => Promise<import("@tcode/shared/sqlite-migrations").MigrationResult>;
  protocolLifecycle?: RunTCodeProtocolAgentOptions["lifecycle"];
  protocolInput?: NodeJS.ReadableStream;
  createManagedCdpBrowserRuntime?: (
    options?: ManagedCdpBrowserRuntimeOptions,
  ) => ReturnType<typeof createManagedCdpBrowserRuntime>;
  createModelAdapter?: (
    options?: CreateModelAdapterOptions,
  ) => ReturnType<typeof createModelAdapter>;
  createProviderEndpointRoutingPort?: (
    options: CreateDefaultProviderEndpointRoutingPortOptions,
  ) => ReturnType<typeof createDefaultProviderEndpointRoutingPort>;
  createTCodeApp?: (
    options?: TCodeAppOptions,
  ) => Awaited<ReturnType<typeof createTCodeApp>> | ReturnType<typeof createTCodeApp>;
  /**
   * Session-event shaper for --output-format stream-json. Defaults to the
   * bootstrap module's, which is also what the protocol server uses; injectable
   * so a caller that supplies its own `createTCodeApp` (tests, embedders) can
   * still stream, since the bootstrap module is not loaded on that path.
   */
  mapSessionEvent?: BootstrapModule["mapSessionEvent"];
  cwd?: () => string;
  env?: CliEnv;
  inspectSkill?: (options: InspectTCodeSkillOptions) => ReturnType<typeof inspectTCodeSkill>;
  inspectWorkspaceHookTrust?: typeof inspectWorkspaceHookTrust;
  grantWorkspaceHookTrust?: typeof grantWorkspaceHookTrust;
  revokeWorkspaceHookTrustCli?: typeof revokeWorkspaceHookTrustCli;
  inspectCustomCommand?: (
    options: InspectTCodeCustomCommandOptions,
  ) => ReturnType<typeof inspectTCodeCustomCommand>;
  loginTCodeCli?: (options?: LoginTCodeCliOptions) => ReturnType<typeof loginTCodeCli>;
  loginBigmodelCodingPlan?: (
    options?: LoginBigmodelCodingPlanOptions,
  ) => ReturnType<typeof loginBigmodelCodingPlan>;
  configureCodingPlanApiKey?: (
    options: ConfigureCodingPlanApiKeyOptions,
  ) => ReturnType<typeof configureCodingPlanApiKey>;
  loadDotenv?: (options?: LoadCliDotenvOptions) => DotenvLoadResult;
  prepareTCodeTelemetryEnv?: typeof prepareTCodeTelemetryEnv;
  projectConfigPath?: string;
  listSessions?: (options: ListTCodeSessionsOptions) => ReturnType<typeof listTCodeSessions>;
  listCustomCommands?: (
    options: ListTCodeCustomCommandsOptions,
  ) => ReturnType<typeof listTCodeCustomCommands>;
  loadCustomCommand?: (
    options: InspectTCodeCustomCommandOptions,
  ) => ReturnType<typeof loadTCodeCustomCommand>;
  // headless slash 路由要和 app facade 的保留名 gate 用同一个判据；默认取 bootstrap 的，
  // 注入点只为让单测不必拉起整个 bootstrap 模块。见 prompt-command.ts。
  isReservedSlashCommandName?: BootstrapModule["isReservedTCodeSlashCommandName"];
  listSkills?: (options: ListTCodeSkillsOptions) => ReturnType<typeof listTCodeSkills>;
  logger?: Logger;
  readClipboardImage?: TuiReadClipboardImage;
  writeClipboardText?: TuiWriteClipboardText;
  resolveLatestSession?: (
    options: ResolveLatestSessionOptions,
  ) => ReturnType<typeof resolveLatestSession>;
  resolveWorkspaceGitBranch?: typeof resolveWorkspaceGitBranch;
  logoutTCodeCli?: (options?: LogoutTCodeCliOptions) => ReturnType<typeof logoutTCodeCli>;
  runTCodeProtocolAgent?: (options?: RunTCodeProtocolAgentOptions) => Promise<void>;
  runTui?: typeof import("@tcode/tui").runTui;
  skipUserConfig?: boolean;
  userConfigPath?: string;
  exitProcess?: (code: number) => void;
  shutdownCleanupTimeoutMs?: number;
  shutdownProcess?: CliShutdownProcess;
  startProcessProviderRegistryRuntime?: typeof startProcessProviderRegistryRuntime;
  shutdownTCodeTelemetry?: typeof shutdownTCodeTelemetry;
}

export type CliPermissionMode = "build" | "plan" | "edit" | "yolo";
// 运行事实来自 contracts；guarded 可以恢复和展示，但不扩大 CLI 的主动切换集合。
export type CliRuntimeMode = CollaborationMode;

export interface CliModeState {
  current?: CliRuntimeMode;
  override?: CliPermissionMode;
}

export interface CliTargetRequest {
  objective: string;
  replaceExisting: boolean;
}

export type ModeCapableApp = Awaited<ReturnType<typeof createTCodeApp>> & {
  getMode?: () => CliRuntimeMode;
  setLocale?: (locale: UiLocale) => Promise<{ locale: "en-US" | "zh-CN" }>;
  setMode?: (mode: CliRuntimeMode) => Promise<{ mode: CliRuntimeMode }>;
};

export interface CliResumeRequest {
  continueSession: boolean;
  resumeSessionId?: string;
}
