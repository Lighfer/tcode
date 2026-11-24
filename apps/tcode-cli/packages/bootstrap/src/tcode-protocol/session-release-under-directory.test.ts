// session/releaseUnderDirectory 契约：CLI 是驻留会话及其忙闲的唯一判定者。
// 删除受管 worktree 前卸载 cwd 位于 worktree 内的全部驻留会话；任一会话忙时全部不卸载。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionId, SessionProjection } from "@tcode/contracts";
import { tcodeProtocolMethods, type TCodeProtocolMessage } from "@tcode/shared";
import type { TCodeApp, TCodeAppOptions } from "../app/types.js";
import { TCodeProtocolAgentServer } from "./server.js";

const tempRoots: string[] = [];

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function createFakeApp(options?: Omit<TCodeAppOptions, "providerRegistry">): TCodeApp {
  const sessionId = (options?.sessionId ?? "sess_test") as SessionId;
  const traceId = options?.traceContext?.traceId ?? ("trace_test" as never);
  return {
    sessionId,
    traceId,
    getMode: () => options?.runtimeConfig?.mode ?? "build",
    getModel: () => "glm/glm-4.6",
    getLocale: () => "en-US",
    getTheme: () => "auto",
    getDefaultThoughtLevel: () => "medium",
    getThoughtLevel: () => "medium",
    listModels: () => [],
    listThoughtLevels: () => ["medium"],
    listCustomCommands: async () => [],
    listMcpServers: async () => ({}),
    listPlugins: async () => ({ loaded: [], failed: [] }) as never,
    readTodos: async () => [],
    readTarget: async () => null,
    loadSessionTranscript: async () => [],
    resume: async () => ({
      directory: options?.runtimeConfig?.workingDirectory ?? join(tmpdir(), "tcode-fake-app"),
      interruptedToolCount: 0,
      messageCount: 0,
      partCount: 0,
      persistedMessagesReloadRequired: false,
      restoredMessages: [],
      traceId,
    }),
    close: async () => {},
    runtime: {
      beginShutdown: () => {},
      hasResidencyBlockingWork: () => false,
      hasActiveOrQueuedTurnWork: () => false,
      hasRunningBackgroundTasks: () => false,
      isSessionPersisted: () => false,
      getActiveTurnInfo: () => undefined,
      getSessionModelSelection: () => undefined,
      subscribeEvents: () => () => {},
      subscribeContextCompositionChanged: () => () => {},
      getProjection: async (): Promise<SessionProjection> =>
        ({
          activeToolCalls: [],
          backgroundTasks: [],
          contextUsed: 0,
          contextWindow: 128_000,
          createdAt: new Date(1),
          id: sessionId,
          mode: "build",
          pendingPermissions: [],
          pendingSteerInputs: [],
          status: "idle",
          streamingToolLedger: [],
          target: null,
          totalTokenCount: 0,
          turnCount: 0,
          updatedAt: new Date(1),
        }) as unknown as SessionProjection,
    },
  } as unknown as TCodeApp;
}

async function request(server: TCodeProtocolAgentServer, method: string, params: unknown) {
  const response = await server.handleMessage({ id: 1, method, params } as TCodeProtocolMessage);
  if (!response || !("result" in response)) throw new Error(JSON.stringify(response));
  return response.result;
}

async function boot() {
  const root = mkdtempSync(join(tmpdir(), "tcode-release-under-dir-"));
  tempRoots.push(root);
  const projectDir = join(root, "repo");
  const worktreeDir = join(root, "worktrees", "3f2a", "repo");
  const otherWorktreeDir = join(root, "worktrees", "9999", "repo");

  const apps: TCodeApp[] = [];
  const controller = new AbortController();
  const server = new TCodeProtocolAgentServer({
    cwd: projectDir,
    env: {
      TCODE_DATA_BASE_DIR: root,
      TCODE_STORAGE_DIR: join(root, ".tcode"),
      TCODE_LOG_DIR: join(root, ".tcode", "cli", "log"),
      HOME: root,
      USERPROFILE: root,
    },
    pluginDiscovery: {
      invalidate() {},
      async discoverPlugins() {
        return {
          commandRoots: [],
          diagnostics: [],
          hooks: {},
          mcpServers: {},
          plugins: [],
          skillRoots: [],
        };
      },
    },
    pluginPreparation: {
      signal: controller.signal,
      startupDegraded: false,
      resolvePlugins: (fn) => fn(),
      prepare: async () => [],
      invalidate() {},
      async dispose() {},
    },
    createTCodeApp: (options) => {
      const app = createFakeApp(options);
      apps.push(app);
      return app;
    },
  });
  await request(server, tcodeProtocolMethods.sessionCreate, {
    workspace: { workspacePath: join(worktreeDir, "packages", "ui"), workspaceKey: projectDir },
  });
  await request(server, tcodeProtocolMethods.sessionCreate, {
    workspace: { workspacePath: projectDir, workspaceKey: projectDir },
  });
  const [inWorktree, inProject] = apps as [TCodeApp, TCodeApp];
  return { server, inWorktree, inProject, worktreeDir, otherWorktreeDir };
}

describe("session/releaseUnderDirectory", () => {
  it("只卸载 cwd 位于目录内的空闲会话", async () => {
    const { server, inWorktree, inProject, worktreeDir } = await boot();
    try {
      const closeWorktree = vi.spyOn(inWorktree, "close");
      const closeProject = vi.spyOn(inProject, "close");
      expect(
        await request(server, tcodeProtocolMethods.sessionReleaseUnderDirectory, {
          directory: worktreeDir,
        }),
      ).toEqual({ released: [inWorktree.sessionId], busy: [] });
      expect(closeWorktree).toHaveBeenCalled();
      expect(closeProject).not.toHaveBeenCalled();
    } finally {
      await server.shutdown();
      server.disposeProjections();
    }
  });

  it("任一会话忙时全部不卸载，返回忙的会话", async () => {
    const { server, inWorktree, worktreeDir } = await boot();
    try {
      const close = vi.spyOn(inWorktree, "close");
      vi.spyOn(inWorktree.runtime, "hasResidencyBlockingWork").mockReturnValue(true);
      expect(
        await request(server, tcodeProtocolMethods.sessionReleaseUnderDirectory, {
          directory: worktreeDir,
        }),
      ).toEqual({ released: [], busy: [inWorktree.sessionId] });
      expect(close).not.toHaveBeenCalled();
    } finally {
      await server.shutdown();
      server.disposeProjections();
    }
  });

  it("目录内没有驻留会话时返回空结果", async () => {
    const { server, otherWorktreeDir } = await boot();
    try {
      expect(
        await request(server, tcodeProtocolMethods.sessionReleaseUnderDirectory, {
          directory: otherWorktreeDir,
        }),
      ).toEqual({ released: [], busy: [] });
    } finally {
      await server.shutdown();
      server.disposeProjections();
    }
  });
});
