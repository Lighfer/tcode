// 受管 worktree 会话在 sessionWorkspaceRoutingEnabled: true 下创建与冷恢复时，
// 反向 session/requestRuntimePreferences（runtime-materialization 与 user-execution）
// 必须携带 Host 连接捕获的 workspace 四字段，而运行 record 与 releaseUnderDirectory 仍保留 worktree cwd。
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { promisify } from "node:util";
import type { SessionId, SessionInfo, SessionProjection } from "@tcode/contracts";
import {
  tcodeProtocolMethods,
  tcodeSessionRequestRuntimePreferencesParamsSchema,
  type TCodeSessionRequestRuntimePreferencesParams,
  type TCodeWorkspaceRef,
} from "@tcode/shared";
import { deriveSessionCreationId } from "@tcode/shared/node";
import { V4_METHODS } from "@tcode/shared/tcode-protocol-v4";
import { projectIdFromDirectory } from "../app/paths.js";
import type { TCodeAppOptions } from "../app/types.js";
import { TCodeProtocolAgentServer } from "./server.js";
import { ownershipWorkspaceRef } from "./workspace.js";

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", ...args],
    { cwd },
  );
}

async function createManagedWorktreeFixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tcode-wt-prefs-")));
  tempRoots.push(root);
  const projectPath = join(root, "projects", "test-repo");
  const dataBaseDir = join(root, "home");
  const worktreeCwd = join(dataBaseDir, ".tcode", "worktrees", "9252", "test-repo");
  await mkdir(projectPath, { recursive: true });
  await writeFile(join(projectPath, "README.md"), "repo\n");
  await git(projectPath, "init", "-q");
  await git(projectPath, "add", ".");
  await git(projectPath, "commit", "-q", "-m", "init");
  await mkdir(join(dataBaseDir, ".tcode", "worktrees", "9252"), { recursive: true });
  await git(projectPath, "worktree", "add", "-q", "--detach", worktreeCwd);
  return {
    dataBaseDir,
    env: {
      ...process.env,
      TCODE_DATA_BASE_DIR: dataBaseDir,
      TCODE_STORAGE_DIR: join(dataBaseDir, ".tcode"),
      TCODE_LOG_DIR: join(dataBaseDir, ".tcode", "cli", "log"),
      HOME: dataBaseDir,
      USERPROFILE: dataBaseDir,
    },
    projectPath,
    worktreeCwd,
  };
}

function createStrictHostHarness(params: {
  env: NodeJS.ProcessEnv;
  hostWorkspace: TCodeWorkspaceRef;
  persistedSessions: Map<string, SessionInfo>;
  appControlEnabled?: boolean;
}) {
  const capturedAppOptions: Array<Omit<TCodeAppOptions, "providerRegistry">> = [];
  const preferenceRequests: TCodeSessionRequestRuntimePreferencesParams[] = [];

  const server = new TCodeProtocolAgentServer({
    cwd: params.hostWorkspace.workspacePath,
    env: params.env,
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
      signal: new AbortController().signal,
      startupDegraded: false,
      resolvePlugins: (fn) => fn(),
      prepare: async () => [],
      invalidate() {},
      async dispose() {},
    },
    sessionStore: {
      getSession: async (id: SessionId) => params.persistedSessions.get(String(id)) ?? null,
      listSessions: async () => [...params.persistedSessions.values()],
      messages: async () => [],
      readTodos: async () => [],
      readTarget: async () => null,
      listSessionInputs: async () => [],
      sessionEntries: async () => [],
      registerSessionRuntime: async () => undefined,
      unregisterSessionRuntime: async () => undefined,
    } as never,
    createTCodeApp: ((options: Omit<TCodeAppOptions, "providerRegistry">) => {
      capturedAppOptions.push(options);
      const sessionId = (options.sessionId ?? "session-stub") as SessionId;
      return {
        sessionId,
        traceId: "trace-stub",
        getMode: () => "build",
        getModel: () => "",
        getThoughtLevel: () => undefined,
        getDefaultThoughtLevel: () => undefined,
        getFollowupMode: () => "queue",
        getModelOption: () => undefined,
        getCurrentModelOption: () => undefined,
        listModels: () => [],
        listThoughtLevels: () => [],
        listCustomCommands: async () => [],
        resume: async () => ({ persistedMessagesReloadRequired: false }),
        close: async () => undefined,
        readToolResultArtifact: async () => ({ ok: false }),
        reloadWorkspaceHookTrust: async () => undefined,
        runtime: {
          sessionId,
          beginShutdown: () => undefined,
          hasResidencyBlockingWork: () => false,
          getSessionModelSelection: () => undefined,
          getPlanEnabled: () => false,
          getWorkMode: () => "coding",
          getActiveTurnInfo: () => undefined,
          isSessionPersisted: () => params.persistedSessions.has(String(sessionId)),
          subscribeEvents: () => () => undefined,
          subscribeContextCompositionChanged: () => () => undefined,
          getProjection: async (): Promise<SessionProjection> => ({
            id: sessionId,
            createdAt: new Date(100),
            updatedAt: new Date(200),
            mode: "build",
            status: "idle",
            turnCount: 0,
            totalTokenCount: 0,
            contextUsed: 0,
            contextWindow: 0,
            pendingPermissions: [],
            pendingSteerInputs: [],
            activeToolCalls: [],
            streamingToolLedger: [],
            backgroundTasks: [],
            target: null,
            targetCompletionVerifications: [],
            targetCompletionVerificationTimeline: [],
          }),
        },
      } as never;
    }) as never,
  });

  server.setNotificationSink((outbound) => {
    if (!("method" in outbound && "id" in outbound)) return;
    if (outbound.method !== tcodeProtocolMethods.sessionRequestRuntimePreferences) return;
    const parsed = tcodeSessionRequestRuntimePreferencesParamsSchema.parse(outbound.params);
    preferenceRequests.push(parsed);
    const incoming = parsed.workspace;
    // 复刻 packages/services/src/tcode-agent/runtimePreferencesDirectory.ts 严格四字段校验。
    if (
      incoming &&
      (incoming.workspaceKey !== params.hostWorkspace.workspaceKey ||
        incoming.workspacePath !== params.hostWorkspace.workspacePath ||
        incoming.workspaceIdentity !== params.hostWorkspace.workspaceIdentity ||
        incoming.remoteSessionId !== params.hostWorkspace.remoteSessionId)
    ) {
      queueMicrotask(() => {
        void server.handleMessage({
          error: { code: -32603, message: "project.session-lineage-invalid" },
          id: outbound.id,
        });
      });
      return;
    }
    queueMicrotask(() => {
      void server.handleMessage({
        id: outbound.id,
        result: {
          appControlEnabled: params.appControlEnabled ?? false,
          askUserQuestionAutoResolutionEnabled: true,
          memoryEnabled: false,
          modelContextBudgetStrategy: "preflight-v1",
          nativeSearchEnhancementsEnabled: true,
          webFetchEnabled: false,
          webFetchPrivateNetworkEnabled: false,
          webSearchEnabled: false,
        },
      });
    });
  });

  return { capturedAppOptions, preferenceRequests, server };
}

function assertSameWorkspaceFourFields(
  actual: TCodeWorkspaceRef | undefined,
  expected: TCodeWorkspaceRef,
) {
  assert.ok(actual, "expected workspace ref on requestRuntimePreferences");
  assert.equal(actual.workspaceKey, expected.workspaceKey);
  assert.equal(actual.workspacePath, expected.workspacePath);
  assert.equal(actual.workspaceIdentity, expected.workspaceIdentity);
  assert.equal(actual.remoteSessionId, expected.remoteSessionId);
}

test("sessionWorkspaceRoutingEnabled 下受管 worktree 创建与冷恢复向 Host 发送连接 workspace 四字段，同时保留 worktree 执行目录", async () => {
  const { env, projectPath, worktreeCwd } = await createManagedWorktreeFixture();
  const hostWorkspace: TCodeWorkspaceRef = {
    workspaceKey: projectPath,
    workspacePath: projectPath,
  };
  const persistedSessions = new Map<string, SessionInfo>();
  const { capturedAppOptions, preferenceRequests, server } = createStrictHostHarness({
    env,
    hostWorkspace,
    persistedSessions,
  });

  try {
    const capRes = await server.handleMessage({
      id: 1,
      method: tcodeProtocolMethods.runtimeCapabilities,
      params: {
        hostCapabilities: {
          sessionDirectorySource: true,
          sessionWorkspaceRouting: true,
        },
      },
    });
    assert.ok(capRes && "result" in capRes);

    // 1. V4 createSession（带 worktree cwd）
    const sessionId = deriveSessionCreationId(projectPath, "client-wt", "cmd-wt-create");
    const createRes = await server.handleMessage({
      id: 2,
      method: V4_METHODS.command,
      params: {
        baseRevision: 0,
        clientId: "client-wt",
        commandId: "cmd-wt-create",
        issuedAt: 1,
        sessionId: null,
        type: "createSession",
        payload: {
          cwd: worktreeCwd,
          persistence: "immediate",
          sessionId,
          workspaceId: projectPath,
        },
      },
    });
    assert.ok(createRes && "result" in createRes, JSON.stringify(createRes));
    assert.equal(
      (createRes.result as { status: string }).status,
      "accepted",
      JSON.stringify(createRes.result),
    );

    assert.equal(preferenceRequests.length, 1);
    assert.equal(preferenceRequests[0]?.scope, "runtime-materialization");
    assert.equal(preferenceRequests[0]?.directorySessionId, sessionId);
    assertSameWorkspaceFourFields(preferenceRequests[0]?.workspace, hostWorkspace);

    // 验证 user-execution 闭包也使用 Host 连接 workspace 而非 worktree cwd
    await capturedAppOptions[0]?.resolveInitialBashShellSelection?.();
    assert.equal(preferenceRequests.length, 2);
    assert.equal(preferenceRequests[1]?.scope, "user-execution");
    assertSameWorkspaceFourFields(preferenceRequests[1]?.workspace, hostWorkspace);

    // 执行面与 record.workspace 仍保留 worktree cwd，且 releaseUnderDirectory 按 worktree cwd 卸载；
    // 但协议出口（session/list 活跃分支与 session/read 快照）统一返回归属项目 workspace。
    assert.equal(capturedAppOptions[0]?.workspaceKey, projectPath);
    assert.equal(capturedAppOptions[0]?.runtimeConfig?.workingDirectory, worktreeCwd);
    assert.equal(capturedAppOptions[0]?.runtimeConfig?.workspacePath, worktreeCwd);

    const activeListRes = await server.handleMessage({
      id: 21,
      method: tcodeProtocolMethods.sessionList,
      params: {},
    });
    assert.ok(activeListRes && "result" in activeListRes, JSON.stringify(activeListRes));
    const activeListed = (
      activeListRes.result as {
        sessions: Array<{ sessionId: string; workspace: TCodeWorkspaceRef }>;
      }
    ).sessions.find((item) => item.sessionId === sessionId);
    assert.ok(activeListed, "expected created active worktree session in session/list");
    assert.equal(activeListed.workspace.workspaceKey, projectPath);
    assert.equal(activeListed.workspace.workspacePath, projectPath);

    const readCreatedRes = await server.handleMessage({
      id: 22,
      method: tcodeProtocolMethods.sessionRead,
      params: { sessionId },
    });
    assert.ok(readCreatedRes && "result" in readCreatedRes, JSON.stringify(readCreatedRes));
    const readSession = (readCreatedRes.result as { session: { workspace: TCodeWorkspaceRef } })
      .session;
    assert.equal(readSession.workspace.workspaceKey, projectPath);
    assert.equal(readSession.workspace.workspacePath, projectPath);

    const releaseCreatedRes = await server.handleMessage({
      id: 3,
      method: tcodeProtocolMethods.sessionReleaseUnderDirectory,
      params: { directory: worktreeCwd },
    });
    assert.ok(releaseCreatedRes && "result" in releaseCreatedRes);
    assert.deepEqual(releaseCreatedRes.result, { busy: [], released: [sessionId] });

    // 2. 冷恢复 session/resume（持久化记录目录为 worktree cwd，Host 传入 project workspace）
    persistedSessions.set(sessionId, {
      directory: worktreeCwd,
      id: sessionId as SessionId,
      path: worktreeCwd,
      projectID: projectIdFromDirectory(projectPath),
      slug: "worktree-task",
      taskType: "interactive",
      time: { created: 100, updated: 200 },
      title: "worktree task",
      version: "1",
    });

    const resumeRes = await server.handleMessage({
      id: 4,
      method: tcodeProtocolMethods.sessionResume,
      params: {
        sessionId,
        workspace: hostWorkspace,
      },
    });
    assert.ok(resumeRes && "result" in resumeRes, JSON.stringify(resumeRes));
    const resumedSession = (resumeRes.result as { session: { workspace: TCodeWorkspaceRef } })
      .session;
    assert.equal(resumedSession.workspace.workspaceKey, projectPath);
    assert.equal(resumedSession.workspace.workspacePath, projectPath);
    assert.equal(capturedAppOptions[1]?.workspaceKey, projectPath);
    assert.equal(capturedAppOptions[1]?.runtimeConfig?.workingDirectory, worktreeCwd);
    assert.equal(capturedAppOptions[1]?.runtimeConfig?.workspacePath, worktreeCwd);

    assert.equal(preferenceRequests.length, 3);
    assert.equal(preferenceRequests[2]?.scope, "runtime-materialization");
    assert.equal(preferenceRequests[2]?.directorySessionId, sessionId);
    assertSameWorkspaceFourFields(preferenceRequests[2]?.workspace, hostWorkspace);

    await capturedAppOptions[1]?.resolveInitialBashShellSelection?.();
    assert.equal(preferenceRequests.length, 4);
    assert.equal(preferenceRequests[3]?.scope, "user-execution");
    assertSameWorkspaceFourFields(preferenceRequests[3]?.workspace, hostWorkspace);

    const releaseResumedRes = await server.handleMessage({
      id: 5,
      method: tcodeProtocolMethods.sessionReleaseUnderDirectory,
      params: { directory: worktreeCwd },
    });
    assert.ok(releaseResumedRes && "result" in releaseResumedRes);
    assert.deepEqual(releaseResumedRes.result, { busy: [], released: [sessionId] });

    // 3. 缺省 workspace 的旧格式 resume 在 routing 开启时不得把 worktree cwd 冒充连接 workspace 发回 Host
    const resumeLegacyRes = await server.handleMessage({
      id: 6,
      method: tcodeProtocolMethods.sessionResume,
      params: { sessionId },
    });
    assert.ok(resumeLegacyRes && "result" in resumeLegacyRes, JSON.stringify(resumeLegacyRes));
    assert.equal(preferenceRequests.length, 5);
    assert.equal(preferenceRequests[4]?.workspace, undefined);
  } finally {
    await server.shutdown();
  }
});

test("ownershipWorkspaceRef 仅收敛本地 worktree 出口，远程 workspace 保持原远端路径", () => {
  const remote: TCodeWorkspaceRef = {
    workspaceIdentity: "remote:ssh:host:22:user:/srv/repo",
    workspaceKey: "remote:ssh:host:22:user:/srv/repo",
    workspacePath: "/srv/repo",
    remoteSessionId: "rs-1",
  };
  assert.deepEqual(ownershipWorkspaceRef(remote), remote);

  const localWorktree: TCodeWorkspaceRef = {
    workspaceKey: "/projects/test-repo",
    workspacePath: "/home/.tcode/worktrees/e0ae/test-repo",
  };
  assert.deepEqual(ownershipWorkspaceRef(localWorktree), {
    workspaceKey: "/projects/test-repo",
    workspacePath: "/projects/test-repo",
  });
});

test("appControlEnabled 下受管 worktree 的 createAppSessionControlBinding 使用收敛后的项目 workspacePath", async () => {
  const { env, projectPath, worktreeCwd } = await createManagedWorktreeFixture();
  const hostWorkspace: TCodeWorkspaceRef = {
    workspaceKey: projectPath,
    workspacePath: projectPath,
  };
  const persistedSessions = new Map<string, SessionInfo>();
  const { capturedAppOptions, server } = createStrictHostHarness({
    env,
    hostWorkspace,
    persistedSessions,
    appControlEnabled: true,
  });

  try {
    const sessionId = deriveSessionCreationId(projectPath, "client-ctrl", "cmd-ctrl-create");
    const createRes = await server.handleMessage({
      id: 1,
      method: V4_METHODS.command,
      params: {
        baseRevision: 0,
        clientId: "client-ctrl",
        commandId: "cmd-ctrl-create",
        issuedAt: 1,
        sessionId: null,
        type: "createSession",
        payload: {
          cwd: worktreeCwd,
          persistence: "immediate",
          sessionId,
          workspaceId: projectPath,
        },
      },
    });
    assert.ok(createRes && "result" in createRes, JSON.stringify(createRes));
    assert.equal(capturedAppOptions[0]?.runtimeConfig?.workingDirectory, worktreeCwd);
    assert.deepEqual(capturedAppOptions[0]?.sessionControl?.context().rootSession, {
      kind: "app",
      sessionId,
      workspacePath: projectPath,
    });

    const releaseRes = await server.handleMessage({
      id: 2,
      method: tcodeProtocolMethods.sessionReleaseUnderDirectory,
      params: { directory: worktreeCwd },
    });
    assert.ok(releaseRes && "result" in releaseRes);

    persistedSessions.set(sessionId, {
      directory: worktreeCwd,
      id: sessionId as SessionId,
      path: worktreeCwd,
      projectID: projectIdFromDirectory(projectPath),
      slug: "worktree-ctrl",
      taskType: "interactive",
      time: { created: 100, updated: 200 },
      title: "worktree ctrl",
      version: "1",
    });

    const resumeRes = await server.handleMessage({
      id: 3,
      method: tcodeProtocolMethods.sessionResume,
      params: {
        sessionId,
        workspace: hostWorkspace,
      },
    });
    assert.ok(resumeRes && "result" in resumeRes, JSON.stringify(resumeRes));
    assert.equal(capturedAppOptions[1]?.runtimeConfig?.workingDirectory, worktreeCwd);
    assert.deepEqual(capturedAppOptions[1]?.sessionControl?.context().rootSession, {
      kind: "app",
      sessionId,
      workspacePath: projectPath,
    });
  } finally {
    await server.shutdown();
  }
});
