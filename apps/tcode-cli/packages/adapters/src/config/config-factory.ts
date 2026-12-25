// Config Factory - Load and merge all config sources

import { resolve } from "node:path";
import type {
  ConfigPort,
  LoggerFactory,
  RuntimeConfig,
  RuntimeConfigPatch,
  WorkspaceHookBundleSnapshot,
} from "@tcode/contracts";
import {
  ConfigScope,
  DefaultRuntimeConfig,
  createWorkspaceHookBundleSnapshot,
} from "@tcode/contracts";
import { remoteWorkspaceTrustIdentity } from "@tcode/shared";
import {
  buildWorkspaceHookBundleSnapshot,
  readWorkspaceHookScriptStates,
  resolveWorkspaceHookRuntimeRoot,
  type WorkspaceHookScriptState,
  type WorkspaceHookRuntimeRoot,
} from "@tcode/shared/workspace-hook-discovery";
import { createConfigPort } from "./index.js";
import {
  loadFileConfig,
  getDefaultConfigPath,
  migrateVisualizeDefaultOffInFileConfig,
  VISUALIZE_PLUGIN_ID,
  type LoadedConfig,
} from "./file-config.adapter.js";
import { parseEnvConfig } from "./env-config.adapter.js";
import { mergeConfigs, createPrioritizedConfig } from "./config-merger.js";
import { createNodeLoggerFactory } from "../logging/index.js";
import {
  loadProjectConfigFile,
  loadProjectConfigs,
  summarizeProjectConfigs,
  type ProjectConfigDiscovery,
  type ProjectConfigFile,
} from "./project-config.adapter.js";
import {
  logConfigDiagnostics,
  resolveEffectiveMcpServers,
  summarizeOptionalProjectConfig,
  withHookConfigSource,
  type McpServerConfigSource,
  type OptionalPathLoadedConfig,
} from "./config-factory-sources.js";
export type { McpServerConfigSource };

export {
  classifyLocalSessionDirectory,
  resolveManagedWorktreeRoots,
  resolveTCodeDataBaseDir,
  resolveWorkspaceHookTrustIdentityForWorkspace,
  type LocalSessionDirectoryRelation,
} from "./workspace-trust-identity.js";

export interface ConfigFactoryOptions {
  /** Path to user config file (default: ~/.tcode/cli/config.json) */
  userConfigPath?: string;
  /** Path to project config file */
  projectConfigPath?: string;
  /** Working directory used to discover project config files */
  workingDirectory?: string;
  /** Opaque workspace identity supplied by the existing Host resolver; local callers fall back to workspacePath. */
  workspaceIdentity?: string;
  /**
   * Hook Trust identity（D23），由调用方经 resolveWorkspaceHookTrustIdentityForWorkspace 预先算好。
   * createConfig 是同步函数，而 resolver 需要异步读取 .git 链接，所以不在这里解析。
   * 缺省时沿用旧规则（远程 identity 优先，否则工作目录）。
   */
  workspaceHookTrustIdentity?: string;
  /** Environment variables (default: process.env) */
  env?: Record<string, string | undefined>;
  /** CLI overrides (highest priority) */
  cliOverrides?: RuntimeConfigPatch;
  /** Skip loading user config file */
  skipUserConfig?: boolean;
  /** Optional logger factory for tests or embedding runtimes. Defaults to the node JSONL logger. */
  loggerFactory?: LoggerFactory;
}

export interface ConfigResult {
  configPort: ConfigPort;
  config: RuntimeConfig;
  sources: {
    user: {
      diagnostics: LoadedConfig["diagnostics"];
      path: string;
      loaded: boolean;
      hasMcpServers: boolean;
      hasUiLocale: boolean;
      hasUiTheme: boolean;
      mcpServerNames: string[];
    };
    project: {
      diagnostics: LoadedConfig["diagnostics"];
      path: string | undefined;
      paths: string[];
      loaded: boolean;
      hasUiLocale: boolean;
      hasUiTheme: boolean;
      hasMcpServers: boolean;
      mcpServerNames: string[];
      uiLocalePath: string | undefined;
      uiThemePath: string | undefined;
      workspaceHookSnapshot?: WorkspaceHookBundleSnapshot;
      /**
       * 审核请求与「审核中 toggle」曾各自推导 runtimeRoot（前者遍历
       * default/user/project/env/cli 全部层，后者只读单层 runtimeConfig.hooks），
       * 两者只要有一处不同就产生不同 bundleDigest，toggle 会被误判为
       * workspace_hooks_snapshot_mismatch。这里导出快照实际使用的 runtimeRoot，
       * 让下游复用同一个值，把一致性变成结构性约束而不是巧合。
       */
      workspaceHookRuntimeRoot?: WorkspaceHookRuntimeRoot;
    };
    plugins: PluginConfigSources;
    mcp: {
      serverSources: Record<string, McpServerConfigSource>;
    };
    env: boolean;
    cli: boolean;
  };
}

export type PluginConfigScope = "user" | "workspace";

export interface PluginConfigSources {
  dirs: {
    user: string[];
    workspace: string[];
  };
  enabled: Record<string, PluginConfigScope>;
  marketplaces: Record<string, PluginConfigScope>;
  options: Record<string, Record<string, PluginConfigScope>>;
  /**
   * 插件选项的原始配置层，按优先级从低到高（user，再按发现顺序的项目配置文件）。
   * 合并后的 options 分不出值来自哪一层；敏感选项要按层叠加私有文件，所以保留原始层。
   */
  optionLayers: PluginOptionLayer[];
  paths: {
    user: string;
    workspace: string | undefined;
  };
}

export interface PluginOptionLayer {
  scope: PluginConfigScope;
  path: string;
  /** workspace 层配置文件的 baseDir；私有文件按它找 workspace 条目。user 层没有。 */
  workspaceRoot?: string;
  options: Record<string, Record<string, string | number | boolean>>;
}

interface LoadedConfigSources {
  userConfigResult: LoadedConfig;
  discoveredProjectConfigs: ProjectConfigDiscovery;
}

function loadConfigSources(options: ConfigFactoryOptions): LoadedConfigSources {
  const userConfigResult: LoadedConfig = options.skipUserConfig
    ? { config: {}, diagnostics: [], path: getDefaultConfigPath(), loaded: false }
    : loadFileConfig(options.userConfigPath);
  const discoveredProjectConfigs: ProjectConfigDiscovery = options.workingDirectory
    ? loadProjectConfigs(options.workingDirectory, options.projectConfigPath)
    : options.projectConfigPath
      ? summarizeProjectConfigs([
          loadProjectConfigFile(options.projectConfigPath, {
            discoveryOrder: 0,
            explicitProjectConfig: true,
          }),
        ])
      : summarizeProjectConfigs([]);
  return { userConfigResult, discoveredProjectConfigs };
}

/** 复用一次读取的配置层；可选迁移失败只影响该层，不能阻断会话装配。 */
export async function createConfigWithPluginMigrations(
  options: ConfigFactoryOptions = {},
): Promise<ConfigResult> {
  const sources = loadConfigSources(options);
  const migrationResults = new Map<string, boolean | undefined>();
  for (const file of [sources.userConfigResult, ...sources.discoveredProjectConfigs.files]) {
    if (!file.pendingVisualizeMigration) continue;
    let enabled: boolean | undefined;
    if (migrationResults.has(file.path)) {
      // 同一文件可能同时用于用户层和显式项目层；每次装载只迁移、告警一次。
      enabled = migrationResults.get(file.path);
    } else {
      try {
        enabled = await migrateVisualizeDefaultOffInFileConfig(file.path);
      } catch (error) {
        // 旧实现让只读仓库或文件锁失败连带阻断 App/技能查询。仅在本次配置层关闭，
        // 不写完成标记；合并仍遵循原有优先级，不能盖掉较高层之后明确开启的值。
        enabled = false;
        const failure = error as NodeJS.ErrnoException & { cause?: NodeJS.ErrnoException };
        const loggerFactory =
          options.loggerFactory ?? createNodeLoggerFactory({ env: options.env });
        loggerFactory
          .createLogger("tcode")
          .child({ module: "adapters.config" })
          .warn("Visualize config migration deferred", {
            event: "config.visualize_migration.deferred",
            configPath: file.path,
            errorCode: failure?.code ?? failure?.cause?.code ?? "UNKNOWN",
          });
      }
      migrationResults.set(file.path, enabled);
    }
    const enabledPlugins = { ...file.config.plugins?.enabledPlugins };
    if (enabled === undefined) delete enabledPlugins[VISUALIZE_PLUGIN_ID];
    else enabledPlugins[VISUALIZE_PLUGIN_ID] = enabled;
    file.config = { ...file.config, plugins: { ...file.config.plugins, enabledPlugins } };
  }
  // Hook Trust 绑定入口脚本内容（docs/specs/workspace-hook-trust.md D24）：读文件是异步 IO，
  // 只能在这个异步入口完成。Runtime 会话只走本入口；同步 createConfig 的入口记为 unverifiable。
  const workspaceHookScriptStates = await readWorkspaceHookScriptStates({
    workspacePath: resolve(options.workingDirectory ?? process.cwd()),
    sources: sources.discoveredProjectConfigs.hookCandidates,
  });
  return assembleConfig(options, sources, workspaceHookScriptStates);
}

/**
 * Create ConfigPort with all sources merged
 *
 * Priority (lowest to highest):
 * 1. System defaults
 * 2. User config file (~/.tcode/cli/config.json)
 * 3. Project config files (root to cwd, then explicit projectConfigPath)
 * 4. Environment variables (TCODE_*)
 * 5. CLI overrides
 */
export function createConfig(options: ConfigFactoryOptions = {}): ConfigResult {
  return assembleConfig(options, loadConfigSources(options));
}

function assembleConfig(
  options: ConfigFactoryOptions,
  sources: LoadedConfigSources,
  workspaceHookScriptStates?: ReadonlyMap<string, WorkspaceHookScriptState>,
): ConfigResult {
  const { userConfigResult, discoveredProjectConfigs } = sources;
  // 1. System defaults
  const configs: ReturnType<typeof createPrioritizedConfig>[] = [
    createPrioritizedConfig(DefaultRuntimeConfig, ConfigScope.System),
  ];

  // 2. User config file
  if (userConfigResult.loaded) {
    configs.push(
      createPrioritizedConfig(
        withHookConfigSource(userConfigResult.config, {
          kind: "user",
          path: userConfigResult.path,
        }),
        ConfigScope.User,
      ),
    );
  }

  // 3. Project config files
  // explicit 配置曾在 auto-discovery 之后手工追加并自行编号，绕过 shared
  // canonical-path dedup；同一文件会进入 snapshot 两次并使既有 Trust 全部 stale。
  // 修法：有 workspace 时由 loadProjectConfigs 统一走 discoverWorkspaceHookConfigPaths，
  // 去重、失败候选占位和 discoveryOrder 均与 Settings builder 同源。
  const projectConfigFiles = discoveredProjectConfigs.files;
  const projectSummary = discoveredProjectConfigs;
  const projectDiagnostics = discoveredProjectConfigs.diagnostics;
  // 配置 diagnostics 过去只返回给调用方，用户导出日志时看不到加载失败或被跳过的 MCP server。
  // 在汇总入口统一写 warn，保留具体文件路径和 JSON path，方便定位迁移配置问题。
  logConfigDiagnostics({
    env: options.env,
    loggerFactory: options.loggerFactory,
    projectDiagnostics,
    userDiagnostics: userConfigResult.diagnostics,
  });
  const projectConfigResult: OptionalPathLoadedConfig =
    summarizeOptionalProjectConfig(projectConfigFiles);
  const projectUiLocalePath = [...projectConfigFiles]
    .reverse()
    .find((file) => file.config.ui?.locale !== undefined)?.path;
  const projectUiThemePath = [...projectConfigFiles]
    .reverse()
    .find((file) => file.config.ui?.theme !== undefined)?.path;

  for (const projectConfig of projectConfigFiles) {
    configs.push(createPrioritizedConfig(projectConfig.config, ConfigScope.Project));
  }

  // 4. Environment variables
  const envConfig = parseEnvConfig(options.env ?? process.env);
  if (Object.keys(envConfig).length > 0) {
    configs.push(
      createPrioritizedConfig(
        withHookConfigSource(envConfig, { kind: "internal" }),
        ConfigScope.Env,
      ),
    );
  }

  // 5. CLI overrides (applied last = highest priority)
  if (options.cliOverrides) {
    configs.push(
      createPrioritizedConfig(
        withHookConfigSource(options.cliOverrides, { kind: "internal" }),
        ConfigScope.Cli,
      ),
    );
  }

  const workspaceHookRuntimeRoot = resolveWorkspaceHookRuntimeRoot([
    DefaultRuntimeConfig.hooks,
    userConfigResult.config.hooks,
    ...projectSummary.hookCandidates.map((candidate) => candidate.hooks),
    envConfig.hooks,
    options.cliOverrides?.hooks,
  ]);
  const workspacePath = resolve(options.workingDirectory ?? process.cwd());
  const fallbackIdentity = options.workspaceIdentity?.trim();
  const workspaceHookSnapshotData = buildWorkspaceHookBundleSnapshot({
    // 未经解析的 identity 与共享 resolver 同一规则：远程保留 host 命名空间、路径取执行目录，
    // 其他自报 identity 忽略。
    workspaceIdentity:
      options.workspaceHookTrustIdentity?.trim() ||
      (fallbackIdentity && remoteWorkspaceTrustIdentity(fallbackIdentity, workspacePath)) ||
      workspacePath,
    workspacePath,
    sources: projectSummary.hookCandidates,
    runtimeRoot: workspaceHookRuntimeRoot,
    ...(workspaceHookScriptStates ? { scriptStates: workspaceHookScriptStates } : {}),
  });
  const workspaceHookSnapshot = workspaceHookSnapshotData
    ? createWorkspaceHookBundleSnapshot(workspaceHookSnapshotData)
    : undefined;

  // Project Hook events stay outside this executable merge. The snapshot above is the only
  // Phase 1 side-channel and cannot be consumed by configured-runner.
  const merged = mergeConfigs(...configs);
  const pluginConfigSources = resolvePluginConfigSources({
    projectConfig: projectConfigResult.config,
    projectFiles: projectConfigFiles,
    projectPath: projectConfigResult.path,
    skipUserConfig: options.skipUserConfig === true,
    userConfig: userConfigResult.config,
    userPath: userConfigResult.path,
  });
  const mcpServerResolution = resolveEffectiveMcpServers({
    cliOverrides: options.cliOverrides,
    envConfig,
    projectConfig: projectConfigResult.config,
    userConfig: userConfigResult.config,
  });
  merged.mcp = {
    ...merged.mcp,
    servers: mcpServerResolution.servers,
  };

  // Create ConfigPort with merged config
  const configPort = createConfigPort(merged);

  return {
    configPort,
    config: configPort.getAll(),
    sources: {
      user: {
        diagnostics: userConfigResult.diagnostics,
        path: userConfigResult.path,
        loaded: userConfigResult.loaded,
        hasMcpServers: userConfigResult.config.mcp?.servers !== undefined,
        hasUiLocale: userConfigResult.config.ui?.locale !== undefined,
        hasUiTheme: userConfigResult.config.ui?.theme !== undefined,
        mcpServerNames: Object.keys(userConfigResult.config.mcp?.servers ?? {}),
      },
      project: {
        diagnostics: projectDiagnostics,
        path: projectConfigResult.path,
        paths: projectSummary.paths,
        loaded: projectConfigResult.loaded,
        hasUiLocale: projectConfigResult.config.ui?.locale !== undefined,
        hasUiTheme: projectConfigResult.config.ui?.theme !== undefined,
        hasMcpServers: projectConfigResult.config.mcp?.servers !== undefined,
        mcpServerNames: projectSummary.mcpServerNames,
        uiLocalePath: projectUiLocalePath,
        uiThemePath: projectUiThemePath,
        ...(workspaceHookSnapshot ? { workspaceHookSnapshot } : {}),
        workspaceHookRuntimeRoot,
      },
      plugins: pluginConfigSources,
      mcp: {
        serverSources: mcpServerResolution.sources,
      },
      env: Object.keys(envConfig).length > 0,
      cli: !!options.cliOverrides,
    },
  };
}

function resolvePluginConfigSources(input: {
  projectConfig: RuntimeConfigPatch;
  projectFiles: readonly ProjectConfigFile[];
  projectPath: string | undefined;
  skipUserConfig: boolean;
  userConfig: RuntimeConfigPatch;
  userPath: string;
}): PluginConfigSources {
  const enabled: Record<string, PluginConfigScope> = {};
  const marketplaces: Record<string, PluginConfigScope> = {};
  const options: Record<string, Record<string, PluginConfigScope>> = {};

  for (const pluginId of Object.keys(input.userConfig.plugins?.enabledPlugins ?? {})) {
    enabled[pluginId] = "user";
  }
  for (const pluginId of Object.keys(input.projectConfig.plugins?.enabledPlugins ?? {})) {
    enabled[pluginId] = "workspace";
  }

  for (const marketplaceId of Object.keys(input.userConfig.plugins?.extraKnownMarketplaces ?? {})) {
    marketplaces[marketplaceId] = "user";
  }
  for (const [pluginId, pluginOptions] of Object.entries(input.userConfig.plugins?.options ?? {})) {
    options[pluginId] = {};
    for (const key of Object.keys(pluginOptions)) options[pluginId][key] = "user";
  }
  for (const [pluginId, pluginOptions] of Object.entries(
    input.projectConfig.plugins?.options ?? {},
  )) {
    const sourceByKey = (options[pluginId] ??= {});
    for (const key of Object.keys(pluginOptions)) sourceByKey[key] = "workspace";
  }

  return {
    dirs: {
      user: input.userConfig.plugins?.dirs ?? [],
      // 项目目录只是待信任候选；config.plugins.dirs 不含它们，发现时按信任记录准入。
      workspace: [...new Set(input.projectFiles.flatMap((file) => file.pluginDirCandidates ?? []))],
    },
    enabled,
    marketplaces,
    options,
    optionLayers: [
      ...(input.skipUserConfig
        ? []
        : [
            {
              scope: "user" as const,
              path: input.userPath,
              options: input.userConfig.plugins?.options ?? {},
            },
          ]),
      ...input.projectFiles.map((file) => ({
        scope: "workspace" as const,
        path: file.path,
        workspaceRoot: file.baseDir,
        options: file.config.plugins?.options ?? {},
      })),
    ],
    paths: {
      user: input.userPath,
      workspace: input.projectPath,
    },
  };
}

export function resolveWorkspaceStorageDir(input: {
  env?: Record<string, string | undefined>;
  workingDirectory: string;
}): string {
  const baseStorageDir = createConfig({ env: input.env }).config.storage.dir;
  const projectConfig = loadProjectConfigs(input.workingDirectory);
  let projectStorageDir: string | undefined;
  for (const file of projectConfig.files) {
    projectStorageDir = file.config.storage?.dir ?? projectStorageDir;
  }
  const envStorageDir = parseEnvConfig(input.env ?? process.env).storage?.dir;
  return envStorageDir ?? projectStorageDir ?? baseStorageDir;
}
