import windowsGhostSession from "./windows-ghost-session.cjs";
import { CuaHelperError } from "./broker.js";
import * as original from "./vendor/host/original-0-index.mjs";

// 原版 helper 的环境变量和消息标签属于既有控制协议，保持原值。
export const HELPER_ADDON_ENV = "ZCODE_CUA_HELPER_ADDON";
export const WINDOWS_DEV_CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";

export const {
  WINDOWS_GHOST_SESSION_PROTOCOL,
  parseWindowsGhostSessionEvent,
  parseWindowsGhostSessionReply,
} = windowsGhostSession;

const UNAVAILABLE = "Computer Use is not available in this build.";

function unavailableReject() {
  return Promise.reject(new CuaHelperError(UNAVAILABLE));
}

export function buildHelperOpenArgs(_spec, _launcherPid) {
  return [];
}

export async function resolveHelperPermissionSubjectIdentity(_appPath) {
  throw new CuaHelperError(UNAVAILABLE);
}

export function isCuaLocalDevelopmentRuntime(_env, _compiledLocalDevelopmentRuntime) {
  return false;
}

export function createCuaHelperInstaller(_options) {
  return {
    ensureInstalled: unavailableReject,
    verifyInstalled: unavailableReject,
  };
}

export const defaultCuaHelperVerifierDependencies = {
  readExecutableArchs: unavailableReject,
  verifyCodeSignature: unavailableReject,
  verifyTeamIdentifier: unavailableReject,
};

export function cuaBrokerRefreshMarkerPath(socketPath) {
  return original.cuaBrokerRefreshMarkerPath(socketPath);
}

export async function publishCuaBrokerRefreshMarker(socketPath, options) {
  return original.publishCuaBrokerRefreshMarker(socketPath, options);
}

export function loadRealNativeAddon(_options) {
  throw new CuaHelperError(UNAVAILABLE);
}

export function resolvePackagedNativeAddonPath(_options) {
  return undefined;
}

export function resolveInTreeAddonPath(_options) {
  return undefined;
}

export function createAxReadOnlyMethods(_source, _registry, _options) {
  return {};
}

export const ROLE_TO_KIND = {};

export function roleToKind(_role) {
  return undefined;
}

export const CuaHelperLifecycleManager = original.CuaHelperLifecycleManager;

export function createProductCuaHelperHost(_options) {
  return createUnavailableCuaHelperHost();
}

function createUnavailableCuaHelperHost() {
  return {
    get running() {
      return false;
    },
    get socketPath() {
      return null;
    },
    get pluginAuthority() {
      return null;
    },
    get reservedTransport() {
      return undefined;
    },
    start: unavailableReject,
    stop: async () => {},
    restart: unavailableReject,
    restartAfterCurrentStart: unavailableReject,
    waitForTransport: unavailableReject,
    checkHealth: unavailableReject,
    queryScreenCaptureProbe: async () => ({
      ok: false,
      reason: UNAVAILABLE,
    }),
    queryScreenRecordingPreflight: async () => undefined,
    queryPermissionStatus: async () => ({}),
  };
}

export function isOfficialCuaPluginEnabledForWorkspace(_options) {
  return false;
}

export function createCuaProductMcpServerResolver(host, options) {
  const resolver = original.createCuaProductMcpServerResolver(host, options);
  if (!options?.windowsTransport) return resolver;
  const transport = options.windowsTransport;
  // 原版只等待旧独立 server 的启动；共享 node_repl 没有显式列表时会提前返回。
  // 内部候选只驱动原版生命周期，不发布为 MCP，也不改写用户配置的来源或凭据。
  const lifecycleCandidate = {
    name: original.OFFICIAL_MCP_SERVER_NAME,
    command: "__tcode_cua_lifecycle__",
    args: [],
    env: [
      { name: original.OFFICIAL_PLUGIN_ID_ENV, value: original.OFFICIAL_PLUGIN_ID },
      { name: original.OFFICIAL_PLUGIN_AUTHORITY_ENV, value: transport.pluginAuthority },
    ],
  };
  return {
    ...resolver,
    async resolveMcpServers(servers) {
      const ready = await resolver.resolveMcpServers([lifecycleCandidate]);
      if (!ready?.length || !host.running || host.socketPath !== transport.socketPath) {
        throw new CuaHelperError("Windows Computer Use helper 尚未就绪");
      }
      return servers;
    },
  };
}

export async function waitForCuaHelperStartup(startup, deadlineMs) {
  return original.waitForCuaHelperStartup(startup, deadlineMs);
}

export function isPotentialTCodeCuaAgentMcpServer(_server) {
  return false;
}

export function isScreenCaptureProbeSuccess(_probe) {
  return false;
}

export const markCuaProductHelperAgentEnvUnavailable =
  original.markCuaProductHelperAgentEnvUnavailable;

export const hasCuaProductHelperAgentEnvUnavailable =
  original.hasCuaProductHelperAgentEnvUnavailable;

// 只提交健康探针开始时观察到的故障代际，迟到探针不得清除新故障。
export const pendingCuaProductHelperRecoveryGeneration =
  original.pendingCuaProductHelperRecoveryGeneration;
export const commitCuaProductHelperRecoveryGeneration =
  original.commitCuaProductHelperRecoveryGeneration;

export async function reapOrphanedHelpers(_options) {}

export async function requestHelperAccessibilityPermissionViaLaunchServices(_options) {
  return { ok: false, reason: UNAVAILABLE };
}

export async function requestHelperScreenRecordingPermissionViaLaunchServices(_options) {
  return { ok: false, reason: UNAVAILABLE };
}
