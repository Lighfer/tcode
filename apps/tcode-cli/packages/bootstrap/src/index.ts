// Bootstrap public API surface.

export * from "./app/create-app.js";
export type {
  ListTCodeSessionsOptions,
  PromptInput,
  ResolveLatestSessionOptions,
  ResumeOptions,
  RunTCodeProtocolAgentOptions,
  SendInputOptions,
  SendInputResult,
  SetLocaleResult,
  SteerTurnOptions,
  SubmitPromptOptions,
  UserPromptInput,
  TCodeApp,
  TCodeAppOptions,
  TCodeModelOption,
} from "./app/types.js";
export * from "./auth-login.js";
export {
  inspectTCodeCustomCommand,
  listTCodeCustomCommands,
  loadTCodeCustomCommand,
} from "./custom-commands.js";
export type {
  InspectTCodeCustomCommandOptions,
  ListTCodeCustomCommandsOptions,
  TCodeCustomCommandInspection,
} from "./custom-commands.js";
export { createModelAdapter } from "./model-factory.js";
export type { CreateModelAdapterOptions } from "./model-factory.js";
export {
  createDefaultProviderEndpointRoutingPort,
  resolveProcessProviderEndpointRoutingPort,
} from "./provider-endpoint-routing.js";
export type {
  CreateDefaultProviderEndpointRoutingPortOptions,
  ResolveProcessProviderEndpointRoutingPortOptions,
} from "./provider-endpoint-routing.js";
export { startProcessProviderRegistryRuntime } from "./app/process-provider-registry-runtime.js";
export type { ProcessProviderRegistryRuntimeOptions } from "./app/process-provider-registry-runtime.js";
export {
  addTCodePluginMarketplace,
  getTCodePluginsOverview,
  installTCodeMarketplacePlugin,
  listTCodePlugins,
  removeTCodePluginMarketplace,
  resolveTCodePlugins,
  setTCodePluginEnabled,
  uninstallTCodeMarketplacePlugin,
  updateTCodeMarketplacePlugin,
  updateTCodePluginMarketplace,
  validateTCodePluginPath,
} from "./plugins.js";
export type {
  AddTCodeMarketplaceOptions,
  InstallTCodeMarketplacePluginOptions,
  ListTCodePluginsOptions,
  RemoveTCodeMarketplaceOptions,
  ResolveTCodePluginsOptions,
  SetTCodePluginEnabledOptions,
  SetTCodePluginEnabledResult,
  UninstallTCodeMarketplacePluginOptions,
  UpdateTCodeMarketplaceOptions,
  UpdateTCodeMarketplacePluginOptions,
  ValidateTCodePluginPathOptions,
  TCodeAvailablePluginData,
  TCodeInstalledPluginData,
  TCodeMarketplaceSummaryData,
  TCodeMarketplaceUpdateData,
  TCodePluginInstallData,
  TCodePluginUpdateData,
  TCodePluginsOverviewData,
} from "./plugins.js";
export { runTCodeProtocolAgent } from "./tcode-protocol-entrypoint.js";
// Exposed for the CLI's --output-format stream-json: it needs the same event
// shape the protocol server emits, rather than inventing a second one.
export { mapSessionEvent } from "./tcode-protocol/session-mapper.js";
export { prepareTCodeTelemetryEnv, shutdownTCodeTelemetry } from "./telemetry-bootstrap.js";
export type { SessionTranscriptMessage, SessionTranscriptPart } from "./session-transcript.js";
export { listTCodeSessions, resolveLatestSession } from "./sessions.js";
export { inspectTCodeSkill, listTCodeSkills } from "./skills.js";
export type {
  InspectTCodeSkillOptions,
  ListTCodeSkillsOptions,
  TCodeSkillInspection,
} from "./skills.js";
// Exposed for the CLI's headless slash routing: it must decide "is this a real
// custom command?" with the *same* reserved-name gate the app facade's
// customCommandPromptResolver applies, or the two disagree and a reserved name
// reaches the model as literal prompt text. See prompt-command.ts.
export { isReservedTCodeSlashCommandName } from "./slash-command-surface.js";
export {
  grantWorkspaceHookTrust,
  inspectWorkspaceHookTrust,
  revokeWorkspaceHookTrustCli,
} from "./workspace-hook-trust-cli.js";
export type {
  WorkspaceHookTrustCliItem,
  WorkspaceHookTrustCliStatus,
  WorkspaceHookTrustCliTarget,
} from "./workspace-hook-trust-cli.js";
export {
  createOfficialPluginPreparation,
  type OfficialPluginPreparation,
} from "./app/bundled-plugins.js";
// 嵌入式调用复用产品请求装配，避免来源头与网络配置漂移。
export { createRuntimeAiSdkModelExecutionConfig } from "./model-config.js";
