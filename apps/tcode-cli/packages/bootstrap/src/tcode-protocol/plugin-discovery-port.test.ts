// createProtocolPluginDiscoveryPort 必须把 server.deps.env 透传给配置解析、存储目录推导与插件发现，
// 不能回落到全局 process.env（否则在独立 env 的服务器实例中会读写宿主真实 ~/.tcode/cli/plugins）。
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import type { PluginDiscoverRequest, PluginPort, SessionId, TraceId } from "@tcode/contracts";
import {
  createOfficialBundledMarketplaceSource,
  TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
} from "@tcode/shared";
import type { OfficialPluginPreparation } from "../app/bundled-plugins.js";
import { getCliStorageRoot, getPluginStorageRoot } from "../app/paths.js";
import { createProtocolPluginDiscoveryPort } from "./plugin-discovery-port.js";
import type { TCodeProtocolAgentServerContext } from "./server-types.js";

const tempRoots: string[] = [];
const NOOP_LOGGER = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function createIsolatedEnv(root: string): NodeJS.ProcessEnv {
  return {
    TCODE_STORAGE_DIR: join(root, ".tcode"),
    TCODE_DATA_BASE_DIR: root,
    TCODE_LOG_DIR: join(root, ".tcode", "cli", "log"),
    HOME: root,
    USERPROFILE: root,
  };
}

function withTemporaryProcessEnv(
  overrides: Record<string, string | undefined>,
  run: () => Promise<void>,
): Promise<void> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return run().finally(() => {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("createProtocolPluginDiscoveryPort 显式透传 server.deps.env 而非回落全局 process.env", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tcode-plugin-port-env-")));
  tempRoots.push(root);

  const projectPath = join(root, "workspace");
  const serverHome = join(root, "server-home");
  const canaryHome = join(root, "process-canary-home");
  await mkdir(projectPath, { recursive: true });
  await mkdir(serverHome, { recursive: true });

  const serverEnv = createIsolatedEnv(serverHome);
  const canaryEnv = createIsolatedEnv(canaryHome);
  const expectedPluginRoot = getPluginStorageRoot(getCliStorageRoot(serverEnv.TCODE_STORAGE_DIR!));
  await mkdir(expectedPluginRoot, { recursive: true });
  await writeFile(
    join(expectedPluginRoot, "known_marketplaces.json"),
    JSON.stringify({
      marketplaces: [
        {
          id: TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
          name: TCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
          source: createOfficialBundledMarketplaceSource(),
          addedAt: new Date().toISOString(),
          lastUpdated: new Date().toISOString(),
          pluginCount: 0,
        },
      ],
    }),
    "utf8",
  );

  const capturedRequests: PluginDiscoverRequest[] = [];
  const preparedStorageRoots: string[] = [];
  const controller = new AbortController();

  const pluginDiscovery: PluginPort = {
    invalidate() {},
    async discoverPlugins(request) {
      capturedRequests.push(request);
      return {
        commandRoots: [],
        diagnostics: [],
        hooks: {},
        mcpServers: {},
        plugins: [],
        skillRoots: [],
      };
    },
  };
  const pluginPreparation: OfficialPluginPreparation = {
    signal: controller.signal,
    startupDegraded: false,
    resolvePlugins: (fn) => fn(),
    async prepare(input) {
      preparedStorageRoots.push(input.storageRoot);
      return [];
    },
    invalidate() {},
    async dispose() {},
  };

  const serverContext = {
    logger: NOOP_LOGGER,
    deps: {
      env: serverEnv,
      pluginDiscovery,
      pluginPreparation,
    },
  } as unknown as TCodeProtocolAgentServerContext;

  await withTemporaryProcessEnv(canaryEnv, async () => {
    const port = createProtocolPluginDiscoveryPort(
      serverContext,
      { workspaceKey: projectPath, workspacePath: projectPath },
      "session-isolated" as SessionId,
    );

    const searchResult = await port.search(
      { query: "" },
      {
        sessionId: "session-isolated" as SessionId,
        toolCallId: "tc-search-1",
        traceId: "trace-plugin-search" as TraceId,
        signal: controller.signal,
      },
    );
    assert.deepEqual(searchResult.plugins, []);
    assert.equal(searchResult.stale, false);
  });

  // search() 先调 refresh() 内的 getTCodePluginsOverview（含一次 resolveTCodePlugins），再调 list() 内的 catalog()（又一次 resolveTCodePlugins）。
  assert.ok(capturedRequests.length >= 2);
  for (const request of capturedRequests) {
    assert.equal(request.env, serverEnv);
    assert.equal(request.storageRoot, expectedPluginRoot);
    assert.equal(request.workingDirectory, projectPath);
  }
  assert.ok(preparedStorageRoots.every((dir) => dir === expectedPluginRoot));
  assert.equal(existsSync(canaryHome), false, "不得读取或写入全局 process.env 指向的目录");
});
