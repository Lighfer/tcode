import {
  tcodePluginsConfigureParamsSchema,
  tcodePluginsResetConfigParamsSchema,
  tcodePluginsInstallParamsSchema,
  tcodePluginsMarketplaceAddParamsSchema,
  tcodePluginsMarketplaceRemoveParamsSchema,
  tcodePluginsMarketplaceUpdateParamsSchema,
  tcodePluginsOverviewParamsSchema,
  tcodePluginsListParamsSchema,
  tcodePluginsSetEnabledParamsSchema,
  tcodePluginsWorkspaceTrustParamsSchema,
  tcodePluginsUninstallParamsSchema,
  tcodePluginsUpdateParamsSchema,
  tcodePluginsValidateParamsSchema,
  tcodePluginsDescribeParamsSchema,
  tcodePluginsRestoreBuiltinParamsSchema,
  type TCodeInstalledPluginSummary,
  type TCodePluginComponentGroup,
  type TCodePluginDiagnostic,
  type TCodePluginInfo,
  type TCodePluginsConfigureResult,
  type TCodePluginsDescribeResult,
  type TCodePluginsInstallResult,
  type TCodePluginsListResult,
  type TCodePluginsMarketplaceMutationResult,
  type TCodePluginsOverviewResult,
  type TCodePluginsRestoreBuiltinResult,
  type TCodePluginsSetEnabledResult,
  type TCodePluginsUninstallResult,
  type TCodePluginsValidateResult,
  type TCodePluginsWorkspaceTrustResult,
  isUserFacingPlugin,
} from "@tcode/shared";
import type { PluginDiagnostic, PluginMetadata } from "@tcode/contracts";
import {
  addTCodePluginMarketplace,
  configureTCodePlugin,
  describeTCodePlugin,
  getTCodePluginsOverview,
  installTCodeMarketplacePlugin,
  removeTCodePluginMarketplace,
  resolveTCodePluginConfigWithSecrets,
  resolveTCodePlugins,
  resetTCodePluginConfig,
  restoreBuiltinPlugin as restoreBuiltinPluginCore,
  setTCodePluginEnabled,
  uninstallTCodeMarketplacePlugin,
  updateTCodePluginMarketplace,
  validateTCodePlugin,
} from "../plugins.js";
import { listInstalledPluginRecords } from "@tcode/adapters/plugins";
import { setWorkspacePluginTrust } from "../workspace-plugin-trust/index.js";
import { withPluginStorageLock } from "../lib/plugin-storage-lock.js";
import { refreshHubMarketplaceIfStale } from "./hub-marketplace.js";
import { resolveOfficialPluginHostMcpServerNames } from "../app/official-plugin-definitions.js";
import {
  createConfigWithPluginMigrations,
  resolvePath,
  type ConfigResult,
} from "@tcode/adapters/config";
import {
  resolvePluginStorageRoot,
  toAvailablePluginSummary,
  toInstalledPluginSummary,
  toMarketplaceSummary,
  withExtensionSummary,
} from "./plugin-protocol-summaries.js";
import { parseParams, type TCodeProtocolAgentServerContext } from "./server-types.js";

// 把 CLI 的 PluginMetadata 投影成协议可序列化的 TCodePluginInfo (只保留 UI 需要的字段)。
function toPluginInfo(plugin: PluginMetadata, configResult?: ConfigResult): TCodePluginInfo {
  const hostMcpServerNames = resolveOfficialPluginHostMcpServerNames(plugin.id);
  const configuredOptions = Object.fromEntries(
    Object.entries(plugin.configuredOptions ?? {}).filter(
      ([key]) => plugin.userConfig?.[key]?.sensitive !== true,
    ),
  );
  const enabledSource = configResult?.sources.plugins.enabled[plugin.id];
  const optionSources = configResult?.sources.plugins.options[plugin.id];
  const rootSource =
    plugin.source === "inline" && configResult
      ? resolveInlinePluginRootSource(plugin.rootPath, configResult)
      : undefined;
  return {
    id: plugin.id,
    name: plugin.name,
    ...(plugin.description !== undefined ? { description: plugin.description } : {}),
    ...(plugin.version !== undefined ? { version: plugin.version } : {}),
    enabled: plugin.enabled,
    source: plugin.source,
    marketplace: plugin.marketplace,
    // manifest 的作者/主页回退字段（商店 listing 优先）。
    ...(plugin.author !== undefined ? { author: plugin.author } : {}),
    ...(plugin.authorUrl !== undefined ? { authorUrl: plugin.authorUrl } : {}),
    ...(plugin.homepage !== undefined ? { homepage: plugin.homepage } : {}),
    skillCount: plugin.skillCount,
    skillRootCount: plugin.skillRootCount,
    commandRootCount: plugin.commandRootCount,
    // 权威组件清单随 list 下发，名称+描述由 loader 枚举（与启用态无关），供详情 UI 直接展示。
    components: plugin.components.map((group) => ({
      kind: group.kind,
      items: group.items.map((item) => ({
        name: item.name,
        ...(item.description ? { description: item.description } : {}),
      })),
    })),
    declaredMcpServerNames: plugin.declaredMcpServerNames,
    mcpServerNames: plugin.mcpServerNames,
    ...(hostMcpServerNames.length > 0 ? { hostMcpServerNames } : {}),
    hookDetails: plugin.hookDetails,
    rootPath: plugin.rootPath,
    // 插件的持久数据目录：App 交给扩展作 ctx.extension.dataPath（plugin-compat.md「Storage Layout」）。
    dataPath: plugin.dataPath,
    ...(plugin.userConfig ? { userConfig: plugin.userConfig } : {}),
    ...(Object.keys(configuredOptions).length > 0 ? { configuredOptions } : {}),
    ...(rootSource ? { rootSource } : {}),
    ...(enabledSource ? { enabledSource } : {}),
    ...(optionSources && Object.keys(optionSources).length > 0 ? { optionSources } : {}),
    ...(plugin.workspaceTrust ? { workspaceTrust: plugin.workspaceTrust } : {}),
  };
}

function resolveInlinePluginRootSource(
  pluginRootPath: string,
  configResult: ConfigResult,
): "user" | "workspace" | undefined {
  const resolvedPluginRoot = normalizePluginRootForComparison(pluginRootPath);
  // Workspace 优先：同一路径同时出现在两层配置时，项目声明是更高优先级的归属证据。
  if (
    configResult.sources.plugins.dirs.workspace.some(
      (rootPath) => normalizePluginRootForComparison(rootPath) === resolvedPluginRoot,
    )
  ) {
    return "workspace";
  }
  if (
    configResult.sources.plugins.dirs.user.some(
      (rootPath) => normalizePluginRootForComparison(rootPath) === resolvedPluginRoot,
    )
  ) {
    return "user";
  }
  return undefined;
}

async function createPluginConfigView(
  context: TCodeProtocolAgentServerContext,
  workspacePath: string,
  configScope: "user" | "workspace" | undefined,
): Promise<ConfigResult> {
  // Settings 的 User 与 Workspace 现在是同一批 Host Plugin 的两个配置视图。
  // User 视图若继续加载 project config，会把 Workspace override 投影成 User 当前值；
  // 不传 workingDirectory 可保留 User/default 层，同时仍由调用方的 workspacePath 决定
  // package storage 和相对执行上下文。
  return createConfigWithPluginMigrations({
    env: context.deps?.env,
    ...(configScope === "user" ? {} : { workingDirectory: workspacePath }),
  });
}

function createMissingConfiguredPluginInfos(
  configResult: ConfigResult,
  discoveredPluginIds: ReadonlySet<string>,
): TCodePluginInfo[] {
  const configuredPluginIds = new Set([
    ...Object.keys(configResult.config.plugins.enabledPlugins),
    ...Object.keys(configResult.config.plugins.options),
  ]);
  return [...configuredPluginIds].flatMap((pluginId) => {
    if (discoveredPluginIds.has(pluginId)) return [];
    const separatorIndex = pluginId.lastIndexOf("@");
    if (separatorIndex <= 0 || separatorIndex === pluginId.length - 1) {
      return [];
    }
    const enabledSource = configResult.sources.plugins.enabled[pluginId];
    const optionSources = configResult.sources.plugins.options[pluginId];
    return [
      {
        id: pluginId,
        name: pluginId.slice(0, separatorIndex),
        enabled: configResult.config.plugins.enabledPlugins[pluginId] ?? false,
        source: "missing",
        marketplace: pluginId.slice(separatorIndex + 1),
        skillCount: 0,
        skillRootCount: 0,
        commandRootCount: 0,
        components: [],
        declaredMcpServerNames: [],
        mcpServerNames: [],
        rootPath: "",
        packageStatus: "missing",
        ...(enabledSource ? { enabledSource } : {}),
        ...(optionSources && Object.keys(optionSources).length > 0 ? { optionSources } : {}),
      },
    ];
  });
}

export function normalizePluginRootForComparison(
  rootPath: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const resolvedRoot = resolvePath(rootPath);
  // Windows 路径不区分大小写，且配置与 loader 可能分别返回正斜杠和反斜杠。
  // 若直接做字符串比较，会把同一个 Workspace plugins.dirs 根误判为无归属。
  return platform === "win32" ? resolvedRoot.replaceAll("\\", "/").toLowerCase() : resolvedRoot;
}

function toPluginDiagnostic(diagnostic: PluginDiagnostic): TCodePluginDiagnostic {
  return {
    code: diagnostic.code,
    message: diagnostic.message,
    severity: diagnostic.severity,
    ...(diagnostic.pluginId !== undefined ? { pluginId: diagnostic.pluginId } : {}),
  };
}

export async function listPlugins(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsListResult> {
  const params = parseParams(tcodePluginsListParamsSchema, rawParams);
  context.deps?.pluginPreparation?.signal.throwIfAborted();
  // optionSources 要包含已迁进私有文件的敏感键（值仍过滤），否则设置页的 scope 标记与
  // 「清除」按钮会在迁移后消失；所以投影用叠加私有文件后的配置视图。
  const configResult = await resolveTCodePluginConfigWithSecrets({
    configResult: await createPluginConfigView(
      context,
      params.workspace.workspacePath,
      params.configScope,
    ),
    workingDirectory: params.workspace.workspacePath,
  });
  const outcome = await resolveTCodePlugins({
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    configResult,
    logger: context.logger,
    workingDirectory: params.workspace.workspacePath,
  });
  // 启动 fallback 只表示能力暂不可用；管理查询不能把它投影成磁盘缺包。
  context.deps?.pluginPreparation?.signal.throwIfAborted();
  const plugins = outcome.plugins.map((plugin) => toPluginInfo(plugin, configResult));
  return {
    plugins: [
      ...plugins,
      ...createMissingConfiguredPluginInfos(
        configResult,
        new Set(plugins.map((plugin) => plugin.id)),
      ),
    ],
    diagnostics: outcome.diagnostics.map(toPluginDiagnostic),
  };
}

export async function setPluginEnabled(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
  abortSignal?: AbortSignal,
): Promise<TCodePluginsSetEnabledResult> {
  const params = parseParams(tcodePluginsSetEnabledParamsSchema, rawParams);
  abortSignal?.throwIfAborted();
  const result = await setTCodePluginEnabled({
    abortSignal,
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    enabled: params.enabled,
    logger: context.logger,
    plugin: params.pluginId,
    scope: params.scope,
    workingDirectory: params.workspace.workspacePath,
  });
  // 启用配置写入当前不可回滚；若取消在 IO 期间到达，只阻断后续响应和 UI 写入。
  abortSignal?.throwIfAborted();
  return {
    plugin: {
      ...toPluginInfo(result.plugin),
      enabledSource: params.scope ?? "user",
    },
    enabled: result.enabled,
  };
}

/** 设置页「项目」视图里信任一个项目目录插件；只写用户域记录，对之后新建的会话生效。 */
export async function setPluginWorkspaceTrust(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsWorkspaceTrustResult> {
  const params = parseParams(tcodePluginsWorkspaceTrustParamsSchema, rawParams);
  const result = await setWorkspacePluginTrust({
    workingDirectory: params.workspace.workspacePath,
    workspaceIdentity: params.workspace.workspaceIdentity,
    env: context.deps?.env,
    pluginRoot: params.pluginRoot,
    declarationDigest: params.declarationDigest,
    trusted: params.trusted,
  });
  context.logger?.info("Workspace plugin trust decided", {
    pluginRoot: params.pluginRoot,
    trusted: params.trusted,
    accepted: result.accepted,
    ...(result.reasonCode ? { reasonCode: result.reasonCode } : {}),
  });
  return result;
}

export async function getPluginsOverview(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsOverviewResult> {
  const params = parseParams(tcodePluginsOverviewParamsSchema, rawParams);
  context.deps?.pluginPreparation?.signal.throwIfAborted();
  await refreshHubMarketplaceIfStale({
    logger: context.logger,
    pluginStorageRoot: resolvePluginStorageRoot(params.workspace.workspacePath),
  });
  const overview = await getTCodePluginsOverview({
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    configResult: await createPluginConfigView(
      context,
      params.workspace.workspacePath,
      params.configScope,
    ),
    logger: context.logger,
    workingDirectory: params.workspace.workspacePath,
  });
  // 查询途中预算到期也走既有失败通道，避免用空发现结果覆盖已安装状态。
  context.deps?.pluginPreparation?.signal.throwIfAborted();
  // 扩展摘要只在被要求时放进 listing：listing 与结果都是 strict，旧 services 解析到新键会让
  // 整个商店打不开。能这样要的 services 已先读过能力位。
  const withSummary = params.includeExtensionSummary === true;
  return {
    marketplaces: overview.marketplaces.map(toMarketplaceSummary),
    availablePlugins: overview.availablePlugins.map((plugin) =>
      toAvailablePluginSummary(withExtensionSummary(plugin, withSummary)),
    ),
    installedPlugins: overview.installedPlugins.map((plugin) =>
      toInstalledPluginSummary(withExtensionSummary(plugin, withSummary)),
    ),
    restorableBuiltins: overview.restorableBuiltins.map(toAvailablePluginSummary),
    diagnostics: overview.diagnostics.map(toPluginDiagnostic),
    capability: { supported: true },
  };
}

export async function addPluginMarketplace(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
  abortSignal?: AbortSignal,
): Promise<TCodePluginsMarketplaceMutationResult> {
  const params = parseParams(tcodePluginsMarketplaceAddParamsSchema, rawParams);
  const marketplace = await addTCodePluginMarketplace({
    abortSignal,
    dryRun: params.dryRun,
    logger: context.logger,
    source: params.source,
    workingDirectory: params.workspace.workspacePath,
  });
  return { marketplace: toMarketplaceSummary(marketplace), diagnostics: [] };
}

export async function removePluginMarketplace(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsMarketplaceMutationResult> {
  const params = parseParams(tcodePluginsMarketplaceRemoveParamsSchema, rawParams);
  await removeTCodePluginMarketplace({
    logger: context.logger,
    marketplace: params.marketplace,
    workingDirectory: params.workspace.workspacePath,
  });
  return { diagnostics: [] };
}

export async function updatePluginMarketplace(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
  abortSignal?: AbortSignal,
): Promise<TCodePluginsMarketplaceMutationResult> {
  const params = parseParams(tcodePluginsMarketplaceUpdateParamsSchema, rawParams);
  const result = await updateTCodePluginMarketplace({
    abortSignal,
    logger: context.logger,
    marketplace: params.marketplace,
    workingDirectory: params.workspace.workspacePath,
  });
  return {
    marketplaces: result.marketplaces.map(toMarketplaceSummary),
    diagnostics: result.diagnostics.map(toPluginDiagnostic),
  };
}

export async function installPlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
  abortSignal?: AbortSignal,
): Promise<TCodePluginsInstallResult> {
  const params = parseParams(tcodePluginsInstallParamsSchema, rawParams);
  const result = await installTCodeMarketplacePlugin({
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    abortSignal,
    dryRun: params.dryRun,
    logger: context.logger,
    marketplace: params.marketplace,
    pluginName: params.pluginName,
    scope: params.scope,
    workingDirectory: params.workspace.workspacePath,
  });
  return {
    dependencyClosure: result.dependencyClosure,
    installedPlugins: result.installedPlugins.map(toInstalledPluginSummary),
    diagnostics: result.diagnostics.map(toPluginDiagnostic),
  };
}

export async function uninstallPlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsUninstallResult> {
  const params = parseParams(tcodePluginsUninstallParamsSchema, rawParams);
  const removed = await uninstallTCodeMarketplacePlugin({
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    logger: context.logger,
    marketplace: params.marketplace,
    pluginId: params.pluginId,
    pluginName: params.pluginName,
    removeCache: params.removeCache,
    workingDirectory: params.workspace.workspacePath,
  });
  return {
    ...(removed ? { removedPlugin: toInstalledPluginSummary(removed) } : {}),
    diagnostics: [],
  };
}

export async function updatePlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsInstallResult> {
  const params = parseParams(tcodePluginsUpdateParamsSchema, rawParams);
  const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
  // 在同一把写锁内选择待更新记录，避免把等锁期间卸载的插件重新装回去。
  return withPluginStorageLock(pluginStorageRoot, async (lock) => {
    const installed = listInstalledPluginRecords(pluginStorageRoot).filter((record) => {
      if (params.pluginId) return record.id === params.pluginId;
      if (params.marketplace) return record.marketplace === params.marketplace;
      return true;
    });
    const installedPlugins: TCodeInstalledPluginSummary[] = [];
    const dependencyClosure: string[] = [];
    // 聚合每条记录重装产生的诊断：installTCodeMarketplacePlugin 失败时不抛错，而是返回
    // CLI 形态的 PluginDiagnostic（见其错误分支的 toMarketplaceInstallDiagnostic），
    // 这里逐条经协议侧 toPluginDiagnostic 投影成 TCodePluginDiagnostic 回传，
    // 让失败的重装显式暴露，而不是静默"成功"。
    const diagnostics: TCodePluginDiagnostic[] = [];
    for (const record of installed) {
      const result = await installTCodeMarketplacePlugin({
        pluginStorageRoot: lock.root,
        pluginStorageLock: lock,
        pluginPreparation: context.deps?.pluginPreparation,
        pluginDiscovery: context.deps?.pluginDiscovery,
        workspaceIdentity: params.workspace.workspaceIdentity,
        remoteSessionId: params.workspace.remoteSessionId,
        logger: context.logger,
        marketplace: record.marketplace,
        pluginName: record.name,
        scope: record.scope,
        workingDirectory: params.workspace.workspacePath,
      });
      installedPlugins.push(...result.installedPlugins.map(toInstalledPluginSummary));
      dependencyClosure.push(...result.dependencyClosure);
      diagnostics.push(...result.diagnostics.map(toPluginDiagnostic));
    }
    return { dependencyClosure, installedPlugins, diagnostics };
  });
}

// 恢复一个被抑制（"卸载"）的内置插件：清除 suppressedBuiltins 标记并立即重新 seed。
// bootstrap 侧的同名函数被别名为 restoreBuiltinPluginCore，避免与本协议处理器重名。
export async function restoreBuiltinPlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsRestoreBuiltinResult> {
  const params = parseParams(tcodePluginsRestoreBuiltinParamsSchema, rawParams);
  await restoreBuiltinPluginCore({
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    logger: context.logger,
    pluginId: params.pluginId,
    workingDirectory: params.workspace.workspacePath,
  });
  return { pluginId: params.pluginId, diagnostics: [] };
}

export async function configurePlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsConfigureResult> {
  const params = parseParams(tcodePluginsConfigureParamsSchema, rawParams);
  await configureTCodePlugin({
    pluginPreparation: context.deps?.pluginPreparation,
    pluginDiscovery: context.deps?.pluginDiscovery,
    workspaceIdentity: params.workspace.workspaceIdentity,
    remoteSessionId: params.workspace.remoteSessionId,
    clearOptionKeys: params.clearOptionKeys,
    dryRun: params.dryRun,
    logger: context.logger,
    options: params.options,
    pluginId: params.pluginId,
    scope: params.scope,
    workingDirectory: params.workspace.workspacePath,
  });
  return { pluginId: params.pluginId, diagnostics: [] };
}

export async function resetPluginConfig(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsConfigureResult> {
  const params = parseParams(tcodePluginsResetConfigParamsSchema, rawParams);
  await resetTCodePluginConfig({
    logger: context.logger,
    pluginId: params.pluginId,
    scope: params.scope,
    workingDirectory: params.workspace.workspacePath,
  });
  return { pluginId: params.pluginId, diagnostics: [] };
}

export async function validatePlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsValidateResult> {
  const params = parseParams(tcodePluginsValidateParamsSchema, rawParams);
  const diagnostics = await validateTCodePlugin({
    logger: context.logger,
    marketplace: params.marketplace,
    pluginName: params.pluginName,
    source: params.source,
    workingDirectory: params.workspace.workspacePath,
  });
  return {
    ok: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    diagnostics: diagnostics.map(toPluginDiagnostic),
    compatibility: {
      runnable: ["skills", "commands", "hooks", "mcpServers", "userConfig"],
      diagnosticOnly: ["agents", "lspServers", "outputStyles", "channels", "settings"],
      unsupported: ["mcpb", "dxt", "npm", "hostPattern", "pathPattern"],
    },
  };
}

export async function describePlugin(
  context: TCodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<TCodePluginsDescribeResult> {
  const params = parseParams(tcodePluginsDescribeParamsSchema, rawParams);
  // 已安装目录、已缓存 manifest 与临时 source 解析都不持锁；只有懒加载 manifest 写入进锁。
  const result = await describeTCodePlugin({
    logger: context.logger,
    marketplace: params.marketplace,
    pluginName: params.pluginName,
    workingDirectory: params.workspace.workspacePath,
  });
  const components: TCodePluginComponentGroup[] = result.components.map((group) => ({
    kind: group.kind,
    items: group.items.map((item) => ({
      name: item.name,
      ...(item.description ? { description: item.description } : {}),
    })),
  }));
  const diagnostics = result.diagnostics.map(toPluginDiagnostic);
  return {
    components,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
    ...(result.metadata ? { metadata: result.metadata } : {}),
  };
}
