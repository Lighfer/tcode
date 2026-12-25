// 受管 worktree = 会话 cwd 集成验收：
// 真实 git 仓库 + 真实 linked worktree（<dataBaseDir>/.tcode/worktrees/<bucket>/<repo>）+
// 真 sqlite sessionStore + TCodeProtocolAgentServer + 真 TCodeApp。
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createModel as createExecutableModel,
  type AiSdkModelAdapter,
  type CreateAiSdkModelOptions,
} from "@tcode/adapters/model";
import { createSqliteSessionStore } from "@tcode/adapters/storage";
import {
  type MessageId,
  type MessagePart,
  type ModelEvent,
  type ModelId,
  type ModelProviderId,
  type ModelRequest,
  type ModelResult,
  type SessionId,
  type WorkspaceId,
} from "@tcode/contracts";
import {
  ApiKeyAccessConfig,
  createRegistryModelConfig,
  createRegistryProviderConfig,
  ModelConfig,
  ModelOptionSpecsConfig,
  ModelPropertiesConfig,
  ProviderApiConfig,
  ProviderConfig,
  ProviderRegistry,
  type ModelId as ProviderModelId,
  type Provider,
  type ProviderId,
} from "@tcode/provider";
import {
  buildRemoteWorkspaceIdentity,
  tcodeProtocolMethods,
  tcodeRuntimeCapabilitiesSchema,
  type TCodeProtocolMessage,
} from "@tcode/shared";
import {
  V4_METHODS,
  V4_NOTIFICATIONS,
  commandAckSchema,
  conversationTopic,
  conversationTopicFrameSchema,
  routedTopicWireFrameSchema,
  sessionsIndexTopic,
  sessionsIndexTopicFrameSchema,
  type ConversationSnapshot,
} from "@tcode/shared/tcode-protocol-v4";
import { createTCodeApp } from "../app/create-app.js";
import { projectIdFromDirectory } from "../app/paths.js";
import type { TCodeApp, TCodeAppOptions } from "../app/types.js";
import { TCodeProtocolAgentServer } from "../tcode-protocol/server.js";

const execFileAsync = promisify(execFile);
const BUCKET = "3f2a";
const REPO = "repo";
const MODEL = { providerId: "fixture", modelId: "glm-4.6" };
const WORKTREE_CREATION_OUTPUT = "Preparing worktree (detached HEAD)\nHEAD is now at abc\n";
const PARENT_SESSION_ID = "sess_worktree_fork_parent";

function createTestModelConfig(): ModelConfig {
  const reasoningLevels = ["low", "medium", "high", "deep"] as const;
  return new ModelConfig({
    enabled: true,
    properties: new ModelPropertiesConfig({
      requiresMfjsToolSchema: false,
      contextWindow: 1_000_000,
      inputFormat: {
        supportsText: true,
        supportsImage: true,
        supportsVideo: true,
        supportsAudio: false,
        supportsPdf: true,
      },
      outputFormat: { supportsText: true },
      supportsToolCall: true,
      supportsJsonSchemaOutput: true,
      supportsNativeWebSearch: false,
      supportsMidConversationSystem: false,
    }),
    optionSpecs: new ModelOptionSpecsConfig({
      reasoningLevel: {
        values: reasoningLevels,
        map: '{"output_config":{"effort":reasoningLevel}}',
      },
      maxOutputTokens: {
        max: 1_000_000,
        map: '{"max_tokens":maxOutputTokens}',
      },
    }),
  });
}

function createTestProviderRegistry(
  modelSelections: readonly { providerId: string; modelId: string }[] = [MODEL],
): ProviderRegistry {
  const seen = new Set<string>();
  const ordered = [MODEL, ...modelSelections].filter((selection) => {
    const key = `${selection.providerId}/${selection.modelId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const modelsByProvider = new Map<string, string[]>();
  for (const selection of ordered) {
    const list = modelsByProvider.get(selection.providerId) ?? [];
    list.push(selection.modelId);
    modelsByProvider.set(selection.providerId, list);
  }
  const modelResult = createRegistryModelConfig(createTestModelConfig());
  if (!modelResult.ok)
    throw new Error(`Invalid test model config: ${JSON.stringify(modelResult.issues)}`);
  const providers: Provider[] = Array.from(modelsByProvider, ([providerId, modelIds]) => {
    const providerResult = createRegistryProviderConfig(
      new ProviderConfig({
        group: "standard-personal",
        access: new ApiKeyAccessConfig({ apiKey: "registry-test-key" }),
        api: new ProviderApiConfig({
          type: "anthropic-messages",
          baseUrl: `https://${providerId}.registry.test`,
        }),
        builtinModelIds: modelIds as ProviderModelId[],
        personalModelIds: [],
        visibility: "visible",
      }),
    );
    if (!providerResult.ok) {
      throw new Error(`Invalid test provider config: ${JSON.stringify(providerResult.issues)}`);
    }
    return {
      providerId: providerId as ProviderId,
      config: providerResult.config,
      models: modelIds.map((modelId) => ({
        modelId: modelId as ProviderModelId,
        config: modelResult.config,
      })),
    };
  });
  return new ProviderRegistry(providers);
}

async function* streamResult(result: Promise<ModelResult>): AsyncIterable<ModelEvent> {
  const resolved = await result;
  if (resolved.text) {
    yield { id: "bootstrap-test-text", type: "text_start" };
    yield { id: "bootstrap-test-text", text: resolved.text, type: "text_delta" };
    yield { id: "bootstrap-test-text", type: "text_end" };
  }
  yield {
    finishReason: resolved.finishReason,
    type: "finish",
    usage: resolved.usage,
  };
}

function createRegistryBackedTestModelAdapter(executor: {
  generateText: (request: ModelRequest) => Promise<ModelResult>;
  streamText?: (request: ModelRequest) => AsyncIterable<ModelEvent>;
}): AiSdkModelAdapter {
  return {
    addStatusSink: () => {},
    createModel: (input: CreateAiSdkModelOptions) =>
      createExecutableModel({
        providerId: input.providerId as ModelProviderId,
        modelId: input.modelId as ModelId,
        displayName: input.displayName,
        properties: input.modelConfig.properties,
        optionSpecs: input.modelConfig.optionSpecs,
        options: input.options,
        executor: {
          generateText: (request) => executor.generateText(request),
          streamText: (request) =>
            executor.streamText?.(request) ?? streamResult(executor.generateText(request)),
        },
      }),
    setModelIoFullRetentionEnabled: () => {},
  } as unknown as AiSdkModelAdapter;
}

type Booted = Awaited<ReturnType<typeof bootServer>>;

async function seedParentSession(
  dbPath: string,
  directory: string,
  options: { workspaceID?: string } = {},
) {
  const store = createSqliteSessionStore({ dbPath });
  const sessionID = PARENT_SESSION_ID as SessionId;
  try {
    await store.createSession({
      id: sessionID,
      projectID: projectIdFromDirectory(directory, options.workspaceID),
      ...(options.workspaceID ? { workspaceID: options.workspaceID as WorkspaceId } : {}),
      slug: "worktree-fork-parent",
      directory,
      path: directory,
      title: "Worktree fork parent",
      version: "test-version",
      time: { created: 1, updated: 2 },
    });
    for (const [index, role, text] of [
      [1, "user", "父任务问题"],
      [2, "assistant", "父任务回答"],
    ] as const) {
      const id = `msg_wt_fork_${role}` as MessageId;
      await store.saveMessage(
        role === "user"
          ? {
              id,
              sessionID,
              role,
              time: { created: index },
              agent: "tcode-agent",
              modelSelection: {
                providerId: MODEL.providerId as ModelProviderId,
                modelId: MODEL.modelId as ModelId,
              },
              tools: {},
            }
          : {
              id,
              sessionID,
              role,
              time: { created: index, completed: index },
              parentID: "msg_wt_fork_user" as MessageId,
              providerId: MODEL.providerId as ModelProviderId,
              modelId: MODEL.modelId as ModelId,
              mode: "build",
              agent: "tcode-agent",
              path: { cwd: directory, root: directory },
              cost: 0,
              tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
            },
      );
      await store.savePart({
        id: `${id}_text` as MessagePart["id"],
        sessionID,
        messageID: id,
        type: "text",
        text,
        time: { start: index, end: index },
      });
    }
  } finally {
    store.close();
  }
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", ...args],
    { cwd },
  );
  return stdout.trim();
}

async function fixture(root: string) {
  const source = join(root, "projects", REPO);
  const dataBaseDir = join(root, "data");
  const worktree = join(dataBaseDir, ".tcode", "worktrees", BUCKET, REPO);
  const plain = join(root, "plain");
  await mkdir(source, { recursive: true });
  await mkdir(plain, { recursive: true });
  await writeFile(join(source, "README.md"), "hello\n");
  await git(source, "init", "-q");
  await git(source, "add", ".");
  await git(source, "commit", "-qm", "init");
  await mkdir(join(dataBaseDir, ".tcode", "worktrees", BUCKET), { recursive: true });
  await git(source, "worktree", "add", "--detach", worktree, "HEAD");
  const sha = await git(worktree, "rev-parse", "HEAD");
  return { source, dataBaseDir, worktree, plain, sha };
}

async function bootServer(dbPath: string, dataBaseDir: string) {
  const store = createSqliteSessionStore({ dbPath });
  try {
    const apps: Array<{ app: TCodeApp; options: Omit<TCodeAppOptions, "providerRegistry"> }> = [];
    const env = {
      TCODE_DATA_BASE_DIR: dataBaseDir,
      TCODE_STORAGE_DIR: join(dataBaseDir, ".tcode"),
      TCODE_LOG_DIR: join(dataBaseDir, ".tcode", "cli", "log"),
      HOME: dataBaseDir,
      USERPROFILE: dataBaseDir,
    };
    const providerRegistry = createTestProviderRegistry([MODEL]);
    const controller = new AbortController();
    const pluginDiscovery = {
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
    };
    const pluginPreparation = {
      signal: controller.signal,
      startupDegraded: false,
      resolvePlugins: <T>(fn: () => Promise<T>) => fn(),
      prepare: async () => [],
      invalidate() {},
      async dispose() {},
    };

    const modelExecutor = {
      async generateText() {
        return {
          finishReason: "stop" as const,
          text: "worktree answer",
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        };
      },
      async *streamText() {
        yield { type: "text_delta" as const, text: "worktree answer" };
        yield { type: "finish" as const, finishReason: "stop" as const, usage: {} };
      },
    };

    const server = new TCodeProtocolAgentServer({
      cwd: dataBaseDir,
      env,
      sessionStore: store,
      pluginDiscovery,
      pluginPreparation,
      createTCodeApp: async (options) => {
        const app = await createTCodeApp({
          ...options,
          runtimeConfig: {
            ...options?.runtimeConfig,
            mcp: { enabled: false },
            titleGeneration: { enabled: false },
          },
          env,
          skipUserConfig: true,
          pluginDiscovery,
          pluginPreparation,
          providerRegistry,
          modelAdapter: createRegistryBackedTestModelAdapter(modelExecutor),
        });
        apps.push({ app, options: options ?? {} });
        return app;
      },
    });
    server.setNotificationSink((message) => {
      if (!("id" in message)) return;
      if (message.method === tcodeProtocolMethods.sessionRequestRuntimePreferences) {
        void server.handleMessage({
          id: message.id,
          result: { nativeSearchEnhancementsEnabled: false, memoryEnabled: false },
        });
      }
    });
    return {
      server,
      store,
      apps,
      close: async () => {
        await server.shutdown();
        server.disposeProjections();
        for (const { app } of apps) await app.close?.();
        store.close();
      },
    };
  } catch (error) {
    store.close();
    throw error;
  }
}

async function requestResult(server: TCodeProtocolAgentServer, message: TCodeProtocolMessage) {
  const response = await server.handleMessage(message);
  if (!response || !("result" in response)) {
    throw new Error(`Expected protocol success response: ${JSON.stringify(response)}`);
  }
  return response.result;
}

function takeInitialFrame(server: TCodeProtocolAgentServer, requestId: string) {
  const messages = server.takePostResponseMessages(requestId);
  const frameMessage = messages.find(
    (message) => "method" in message && message.method === V4_NOTIFICATIONS.conversationFrame,
  );
  if (!frameMessage) throw new Error("Expected an initial conversation frame");
  const wire = routedTopicWireFrameSchema.parse((frameMessage as { params: unknown }).params);
  if (wire.kind !== "complete") throw new Error("Expected one complete physical wire");
  return wire.frame;
}

async function conversationSnapshot(
  booted: Booted,
  sessionId: string,
  workspace?: { workspaceKey: string; workspacePath: string },
): Promise<ConversationSnapshot> {
  const id = `subscribe-${sessionId}-${Math.random()}`;
  await requestResult(booted.server, {
    id,
    method: V4_METHODS.conversationSubscribe,
    params: {
      topic: conversationTopic(sessionId),
      connectionId: id,
      clientMode: "desktop-continuous",
      ...(workspace ? { workspace } : {}),
    },
  });
  const frame = conversationTopicFrameSchema.parse(takeInitialFrame(booted.server, id));
  if (frame.payload.kind !== "snapshot") throw new Error("Expected conversation snapshot");
  return frame.payload.snapshot;
}

async function sessionsIndexIds(
  booted: Booted,
  workspaceId: string,
  worktreeSessionIds?: string[],
): Promise<string[]> {
  const id = `index-${workspaceId}-${Math.random()}`;
  await requestResult(booted.server, {
    id,
    method: V4_METHODS.conversationSubscribe,
    params: {
      topic: sessionsIndexTopic(workspaceId),
      connectionId: id,
      clientMode: "desktop-continuous",
      ...(worktreeSessionIds ? { worktreeSessionIds } : {}),
    },
  });
  const frame = sessionsIndexTopicFrameSchema.parse(takeInitialFrame(booted.server, id));
  if (frame.payload.kind !== "snapshot") throw new Error("Expected sessions-index snapshot");
  return frame.payload.snapshot.sessions.map((session) => session.sessionId).sort();
}

function command(
  id: string,
  type: string,
  payload: Record<string, unknown>,
  extra: { sessionId?: string | null; baseRevision?: number; baseLogEpoch?: string } = {},
) {
  return {
    id,
    method: V4_METHODS.command,
    params: {
      commandId: id,
      clientId: "client-worktree-cwd",
      sessionId: extra.sessionId ?? null,
      ...(extra.baseRevision !== undefined ? { baseRevision: extra.baseRevision } : {}),
      ...(extra.baseLogEpoch ? { baseLogEpoch: extra.baseLogEpoch } : {}),
      type,
      payload,
      issuedAt: 1_700_000_000_000,
    },
  };
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function rowKinds(snapshot: ConversationSnapshot): string[] {
  return snapshot.rows.window.map((row) =>
    row.kind === "timelineMarker" ? `marker:${row.marker.type}` : row.kind,
  );
}

describe(
  "受管 worktree 作为会话 cwd（集成：真 git worktree + sqlite + server + app）",
  { timeout: 30_000 },
  () => {
    let root: string;
    let paths: Awaited<ReturnType<typeof fixture>>;

    beforeEach(async () => {
      root = await realpath(await mkdtemp(join(tmpdir(), "tcode-v4-worktree-cwd-")));
      paths = await fixture(root);
    });

    afterEach(async () => {
      await rm(root, { force: true, recursive: true });
    });

    it("runtime/capabilities 声明 worktreeCwd，不再声明 forkTargetWorkspace", async () => {
      const booted = await bootServer(join(root, "capabilities.db"), paths.dataBaseDir);
      try {
        const capabilities = await requestResult(booted.server, {
          id: "capabilities",
          method: tcodeProtocolMethods.runtimeCapabilities,
          params: {},
        });
        expect(capabilities).toMatchObject({ worktreeCwd: true });
        expect(capabilities).not.toHaveProperty("forkTargetWorkspace");
      } finally {
        await booted.close();
      }
    });

    it("runtime/capabilities 声明 conversationQuoteComment，App 才提供选区批注入口", async () => {
      const booted = await bootServer(join(root, "quote-comment.db"), paths.dataBaseDir);
      try {
        const capabilities = await requestResult(booted.server, {
          id: "capabilities-quote-comment",
          method: tcodeProtocolMethods.runtimeCapabilities,
          params: {},
        });
        expect(tcodeRuntimeCapabilitiesSchema.parse(capabilities)).toMatchObject({
          conversationQuoteComment: true,
        });
      } finally {
        await booted.close();
      }
    });

    it("createSession.cwd：key 属于项目、在 worktree 执行；首轮前落盘标记；冷恢复保持 cwd", async () => {
      const dbPath = join(root, "create.db");
      const live = await bootServer(dbPath, paths.dataBaseDir);
      let sessionId = "";
      try {
        const ack = commandAckSchema.parse(
          await requestResult(
            live.server,
            command("create-wt", "createSession", {
              workspaceId: paths.source,
              cwd: paths.worktree,
              worktreeCreation: {
                path: paths.worktree,
                sha: paths.sha,
                ref: null,
                output: WORKTREE_CREATION_OUTPUT,
              },
              firstInput: { text: "在 worktree 里工作", modelSelection: MODEL },
            }),
          ),
        );
        expect(ack.status).toBe("accepted");
        if (ack.result?.type !== "createSession") throw new Error("Expected createSession result");
        sessionId = ack.result.sessionId;
        const created = live.apps.at(-1)!;
        expect(created.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        expect(created.options.workspaceKey).toBe(paths.source);
        expect(
          (created.app.runtime as unknown as { config: { workspaceKey?: string } }).config
            .workspaceKey,
        ).toBe(paths.source);
        expect(created.app.runtime.getProjectId()).toBe(projectIdFromDirectory(paths.source));

        await waitFor(async () => {
          const messages = await live.store.messages({ sessionID: sessionId as SessionId });
          return messages.some((message) => message.info.role === "user");
        });
        const stored = await live.store.getSession(sessionId as SessionId);
        expect(stored).toMatchObject({ directory: paths.worktree, path: paths.worktree });
        expect(stored?.workspaceID).toBeUndefined();
        const firstMessage = (await live.store.messages({ sessionID: sessionId as SessionId }))[0]!;
        expect(firstMessage.parts).toEqual([
          expect.objectContaining({
            type: "timeline",
            timelineType: "worktree_creation",
            worktreeCreation: {
              path: paths.worktree,
              sha: paths.sha,
              ref: null,
              output: WORKTREE_CREATION_OUTPUT,
            },
          }),
        ]);

        const liveKinds = rowKinds(await conversationSnapshot(live, sessionId));
        expect(liveKinds.indexOf("marker:worktreeCreated")).toBeGreaterThanOrEqual(0);
        expect(liveKinds.indexOf("marker:worktreeCreated")).toBeLessThan(
          liveKinds.indexOf("userInput"),
        );
        expect(await sessionsIndexIds(live, paths.source)).toContain(sessionId);
      } finally {
        await live.close();
      }

      const cold = await bootServer(dbPath, paths.dataBaseDir);
      try {
        const wrongWorkspace = { workspaceKey: paths.source, workspacePath: paths.plain };
        const rejectedCold = await cold.server.handleMessage({
          id: "reject-foreign-cold-workspace",
          method: tcodeProtocolMethods.sessionResume,
          params: { sessionId, workspace: wrongWorkspace },
        });
        expect(rejectedCold).toHaveProperty("error");
        expect(cold.apps).toHaveLength(0);
        expect(await sessionsIndexIds(cold, paths.source)).not.toContain(sessionId);
        expect(await sessionsIndexIds(cold, paths.source, [sessionId, "sess_foreign"])).toContain(
          sessionId,
        );
        const snapshot = await conversationSnapshot(cold, sessionId, {
          workspaceKey: paths.source,
          workspacePath: paths.source,
        });
        const kinds = rowKinds(snapshot);
        expect(kinds.filter((kind) => kind === "marker:worktreeCreated")).toHaveLength(1);
        expect(kinds.indexOf("marker:worktreeCreated")).toBeLessThan(kinds.indexOf("userInput"));
        const resumed = cold.apps.at(-1)!;
        expect(resumed.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        expect(resumed.options.runtimeConfig?.workspacePath).toBe(paths.worktree);
        expect(resumed.options.workspaceKey).toBe(paths.source);
        await requestResult(cold.server, {
          id: "ensure-active-from-project",
          method: tcodeProtocolMethods.sessionResume,
          params: {
            sessionId,
            workspace: { workspaceKey: paths.source, workspacePath: paths.source },
          },
        });
        const rejectedActive = await cold.server.handleMessage({
          id: "reject-foreign-active-workspace",
          method: tcodeProtocolMethods.sessionResume,
          params: { sessionId, workspace: wrongWorkspace },
        });
        expect(rejectedActive).toHaveProperty("error");
        expect(cold.apps).toHaveLength(1);
      } finally {
        await cold.close();
      }

      await rm(paths.worktree, { recursive: true, force: true });
      const afterRemoval = await bootServer(dbPath, paths.dataBaseDir);
      try {
        expect(await sessionsIndexIds(afterRemoval, paths.source, [sessionId])).toContain(
          sessionId,
        );
      } finally {
        await afterRemoval.close();
      }
    });

    it("冷恢复归属：Host key 大小写与磁盘不同、worktree 已删除时仍属于项目", async () => {
      const dbPath = join(root, "ownership.db");
      const live = await bootServer(dbPath, paths.dataBaseDir);
      let sessionId = "";
      try {
        const ack = commandAckSchema.parse(
          await requestResult(
            live.server,
            command("create-wt-ownership", "createSession", {
              workspaceId: paths.source,
              cwd: paths.worktree,
              firstInput: { text: "归属校验", modelSelection: MODEL },
            }),
          ),
        );
        if (ack.result?.type !== "createSession") throw new Error("Expected createSession result");
        sessionId = ack.result.sessionId;
        await waitFor(async () => {
          const messages = await live.store.messages({ sessionID: sessionId as SessionId });
          return messages.some((message) => message.info.role === "user");
        });
      } finally {
        await live.close();
      }

      const caseVariant = join(root, "projects", REPO.toUpperCase());
      const caseInsensitive = await realpath(caseVariant).then(
        () => true,
        () => false,
      );
      if (caseInsensitive) {
        const cold = await bootServer(dbPath, paths.dataBaseDir);
        try {
          const snapshot = await conversationSnapshot(cold, sessionId, {
            workspaceKey: caseVariant,
            workspacePath: caseVariant,
          });
          expect(rowKinds(snapshot)).toContain("userInput");
          expect(cold.apps.at(-1)?.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        } finally {
          await cold.close();
        }
      }

      await rm(paths.worktree, { recursive: true, force: true });
      const afterRemoval = await bootServer(dbPath, paths.dataBaseDir);
      try {
        const snapshot = await conversationSnapshot(afterRemoval, sessionId, {
          workspaceKey: paths.source,
          workspacePath: paths.source,
        });
        expect(rowKinds(snapshot)).toContain("userInput");
        const rejected = await afterRemoval.server.handleMessage({
          id: "reject-foreign-after-removal",
          method: tcodeProtocolMethods.sessionResume,
          params: {
            sessionId,
            workspace: { workspaceKey: paths.source, workspacePath: paths.plain },
          },
        });
        expect(rejected).toHaveProperty("error");
      } finally {
        await afterRemoval.close();
      }
    });

    it("冷恢复归属：不同目录（含近似 slug）不能借用当前 key 恢复会话", async () => {
      const spaced = join(root, "projects", "my project");
      const dashed = join(root, "projects", "my-project");
      await mkdir(spaced, { recursive: true });
      await mkdir(dashed, { recursive: true });
      // TCode 使用完整路径的 SHA-256 生成 proj_v2_ 项目 ID，已从源头消除仅靠 slug 导致的碰撞
      expect(projectIdFromDirectory(spaced)).not.toBe(projectIdFromDirectory(dashed));
      const dbPath = join(root, "slug-collision.db");
      const live = await bootServer(dbPath, paths.dataBaseDir);
      let sessionId = "";
      try {
        const ack = commandAckSchema.parse(
          await requestResult(
            live.server,
            command("create-spaced", "createSession", {
              workspaceId: spaced,
              firstInput: { text: "另一个项目", modelSelection: MODEL },
            }),
          ),
        );
        if (ack.result?.type !== "createSession") throw new Error("Expected createSession result");
        sessionId = ack.result.sessionId;
        await waitFor(async () => {
          const messages = await live.store.messages({ sessionID: sessionId as SessionId });
          return messages.some((message) => message.info.role === "user");
        });
      } finally {
        await live.close();
      }

      const cold = await bootServer(dbPath, paths.dataBaseDir);
      try {
        const rejected = await cold.server.handleMessage({
          id: "reject-slug-collision",
          method: tcodeProtocolMethods.sessionResume,
          params: { sessionId, workspace: { workspaceKey: dashed, workspacePath: dashed } },
        });
        expect(rejected).toHaveProperty("error");
        expect(cold.apps).toHaveLength(0);
      } finally {
        await cold.close();
      }
    });

    it("subscribe 之外的冷恢复入口（plans、改名）使用 Host 注入的项目 workspace", async () => {
      const dbPath = join(root, "query-resume.db");
      const live = await bootServer(dbPath, paths.dataBaseDir);
      let sessionId = "";
      try {
        const ack = commandAckSchema.parse(
          await requestResult(
            live.server,
            command("create-wt-query", "createSession", {
              workspaceId: paths.source,
              cwd: paths.worktree,
              firstInput: { text: "计划目录冷恢复", modelSelection: MODEL },
            }),
          ),
        );
        if (ack.result?.type !== "createSession") throw new Error("Expected createSession result");
        sessionId = ack.result.sessionId;
        await waitFor(async () => {
          const messages = await live.store.messages({ sessionID: sessionId as SessionId });
          return messages.some((message) => message.info.role === "user");
        });
      } finally {
        await live.close();
      }

      const project = { workspaceKey: paths.source, workspacePath: paths.source };
      const queried = await bootServer(dbPath, paths.dataBaseDir);
      try {
        await requestResult(queried.server, {
          id: "plans-cold",
          method: V4_METHODS.conversationPlans,
          params: { sessionId, workspace: project },
        });
        const resumed = queried.apps.at(-1)!;
        expect(resumed.options.workspaceKey).toBe(paths.source);
        expect(resumed.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
      } finally {
        await queried.close();
      }

      const renamed = await bootServer(dbPath, paths.dataBaseDir);
      try {
        const envelope = command(
          "rename-cold",
          "renameSession",
          { title: "改名后" },
          { sessionId },
        );
        const ack = commandAckSchema.parse(
          await requestResult(renamed.server, {
            ...envelope,
            params: { ...envelope.params, workspace: project },
          }),
        );
        expect(ack.status).toBe("accepted");
        expect(renamed.apps.at(-1)?.options.workspaceKey).toBe(paths.source);
      } finally {
        await renamed.close();
      }
    });

    it("createSession.cwd 指向普通目录：项目身份回退为 cwd", async () => {
      const booted = await bootServer(join(root, "fallback.db"), paths.dataBaseDir);
      try {
        const ack = commandAckSchema.parse(
          await requestResult(
            booted.server,
            command("create-plain", "createSession", {
              workspaceId: paths.source,
              cwd: paths.plain,
            }),
          ),
        );
        expect(ack.status).toBe("accepted");
        expect(booted.apps.at(-1)!.app.runtime.getProjectId()).toBe(
          projectIdFromDirectory(paths.plain),
        );
      } finally {
        await booted.close();
      }
    });

    it("远程 workspace：createSession.cwd、冷恢复、冷列表与本地相同且不误落本地 workspace", async () => {
      const identity = buildRemoteWorkspaceIdentity(paths.source, {
        kind: "ssh",
        host: "example.test",
        port: 22,
        username: "coder",
      });
      const dbPath = join(root, "remote-create.db");
      const live = await bootServer(dbPath, paths.dataBaseDir);
      let sessionId = "";
      try {
        const ack = commandAckSchema.parse(
          await requestResult(
            live.server,
            command("create-remote-wt", "createSession", {
              workspaceId: identity,
              cwd: paths.worktree,
              worktreeCreation: { path: paths.worktree, sha: paths.sha, ref: null, output: "" },
              firstInput: { text: "远程 worktree", modelSelection: MODEL },
            }),
          ),
        );
        expect(ack.status).toBe("accepted");
        if (ack.result?.type !== "createSession") throw new Error("Expected createSession result");
        sessionId = ack.result.sessionId;
        const created = live.apps.at(-1)!;
        expect(created.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        expect(created.options.workspaceKey).toBe(identity);
        expect(created.options.runtimeConfig?.workspacePath).toBe(paths.worktree);
        expect(created.options.runtimeConfig?.workspacePath).not.toBe(paths.source);
        expect(created.app.runtime.getProjectId()).toBe(
          projectIdFromDirectory(paths.source, identity),
        );
        await waitFor(async () => {
          const messages = await live.store.messages({ sessionID: sessionId as SessionId });
          return messages.some((message) => message.info.role === "user");
        });
        const stored = await live.store.getSession(sessionId as SessionId);
        expect(stored).toMatchObject({
          directory: paths.worktree,
          path: paths.worktree,
          workspaceID: identity,
        });
        expect(await sessionsIndexIds(live, identity)).toContain(sessionId);
      } finally {
        await live.close();
      }

      const cold = await bootServer(dbPath, paths.dataBaseDir);
      try {
        const project = {
          workspaceKey: identity,
          workspaceIdentity: identity,
          workspacePath: paths.source,
        };
        const rejected = await cold.server.handleMessage({
          id: "reject-remote-foreign",
          method: tcodeProtocolMethods.sessionResume,
          params: {
            sessionId,
            workspace: { ...project, workspacePath: paths.plain },
          },
        });
        expect(rejected).toHaveProperty("error");
        expect(cold.apps).toHaveLength(0);
        expect(await sessionsIndexIds(cold, identity)).not.toContain(sessionId);
        expect(await sessionsIndexIds(cold, identity, [sessionId])).toContain(sessionId);
        const snapshot = await conversationSnapshot(cold, sessionId, project);
        expect(rowKinds(snapshot)).toContain("userInput");
        const resumed = cold.apps.at(-1)!;
        expect(resumed.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        expect(resumed.options.workspaceKey).toBe(identity);
        expect(resumed.options.runtimeConfig?.workspacePath).toBe(paths.worktree);
        await requestResult(cold.server, {
          id: "ensure-remote-active",
          method: tcodeProtocolMethods.sessionResume,
          params: { sessionId, workspace: project },
        });
      } finally {
        await cold.close();
      }

      await rm(paths.worktree, { recursive: true, force: true });
      const afterRemoval = await bootServer(dbPath, paths.dataBaseDir);
      try {
        expect(await sessionsIndexIds(afterRemoval, identity)).not.toContain(sessionId);
        expect(await sessionsIndexIds(afterRemoval, identity, [sessionId])).toContain(sessionId);
      } finally {
        await afterRemoval.close();
      }
    });

    it("远程 workspace：forkAssistant.targetCwd 的 child 在远程 workspace 中注册", async () => {
      const identity = buildRemoteWorkspaceIdentity(paths.source, {
        kind: "ssh",
        host: "example.test",
        port: 22,
        username: "coder",
      });
      const dbPath = join(root, "remote-fork.db");
      await seedParentSession(dbPath, paths.source, { workspaceID: identity });
      const booted = await bootServer(dbPath, paths.dataBaseDir);
      const childSessionId = "sess_remote_worktree_fork_child";
      try {
        const project = {
          workspaceKey: identity,
          workspaceIdentity: identity,
          workspacePath: paths.source,
        };
        const snapshot = await conversationSnapshot(booted, PARENT_SESSION_ID, project);
        const assistantRow = snapshot.rows.window.find(
          (row) => row.kind === "assistantText" && row.actions?.canFork,
        )!;
        const ack = commandAckSchema.parse(
          await requestResult(
            booted.server,
            command(
              "remote-fork",
              "forkAssistant",
              {
                target: { rowId: assistantRow.rowId, entityId: assistantRow.entityId },
                targetCwd: {
                  cwd: paths.worktree,
                  childSessionId,
                  worktreeCreation: { path: paths.worktree, sha: paths.sha, ref: null, output: "" },
                },
              },
              {
                sessionId: PARENT_SESSION_ID,
                baseRevision: snapshot.revision,
                baseLogEpoch: snapshot.logEpoch,
              },
            ),
          ),
        );
        expect(ack).toMatchObject({
          status: "accepted",
          result: { type: "forkAssistant", sessionId: childSessionId },
        });
        const childApp = booted.apps.at(-1)!;
        expect(childApp.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        expect(childApp.options.runtimeConfig?.workspacePath).toBe(paths.worktree);
        expect(childApp.options.workspaceKey).toBe(identity);
        expect(await booted.store.getSession(childSessionId as SessionId)).toMatchObject({
          directory: paths.worktree,
          path: paths.worktree,
          workspaceID: identity,
          projectID: projectIdFromDirectory(paths.source, identity),
        });
      } finally {
        await booted.close();
      }
    });

    it("forkAssistant.targetCwd：child 在同一进程与 workspace 注册，cwd 为 worktree，追加标记，重试幂等", async () => {
      const dbPath = join(root, "fork.db");
      await seedParentSession(dbPath, paths.source);
      const booted = await bootServer(dbPath, paths.dataBaseDir);
      const childSessionId = "sess_worktree_fork_child";
      try {
        const parentId = PARENT_SESSION_ID;
        const snapshot = await conversationSnapshot(booted, parentId);
        const assistantRow = snapshot.rows.window.find(
          (row) => row.kind === "assistantText" && row.actions?.canFork,
        )!;
        const appsBeforeFork = booted.apps.length;
        const forkPayload = {
          target: { rowId: assistantRow.rowId, entityId: assistantRow.entityId },
          targetCwd: {
            cwd: paths.worktree,
            childSessionId,
            worktreeCreation: { path: paths.worktree, sha: paths.sha, ref: null, output: "" },
          },
        };
        const fork = (id: string) =>
          command(id, "forkAssistant", forkPayload, {
            sessionId: parentId,
            baseRevision: snapshot.revision,
            baseLogEpoch: snapshot.logEpoch,
          });
        const ack = commandAckSchema.parse(await requestResult(booted.server, fork("fork-1")));
        expect(ack).toMatchObject({
          status: "accepted",
          result: { type: "forkAssistant", sessionId: childSessionId },
        });
        expect(booted.apps.length).toBe(appsBeforeFork + 1);
        const childApp = booted.apps.at(-1)!;
        expect(childApp.options.runtimeConfig?.workingDirectory).toBe(paths.worktree);
        expect(childApp.options.workspaceKey).toBe(paths.source);

        const child = await booted.store.getSession(childSessionId as SessionId);
        expect(child).toMatchObject({
          parentID: parentId,
          taskType: "fork",
          directory: paths.worktree,
          path: paths.worktree,
          projectID: projectIdFromDirectory(paths.source),
        });
        expect(child?.workspaceID).toBeUndefined();
        expect(childApp.options.runtimeConfig?.workspacePath).toBe(paths.worktree);
        expect(childApp.options.runtimeConfig?.workspacePath).toBe(child?.path);

        const childKinds = rowKinds(await conversationSnapshot(booted, childSessionId));
        expect(childKinds).toContain("marker:forkNotice");
        expect(childKinds.indexOf("marker:worktreeCreated")).toBeGreaterThan(
          childKinds.indexOf("marker:forkNotice"),
        );

        const retry = commandAckSchema.parse(await requestResult(booted.server, fork("fork-2")));
        expect(["accepted", "duplicate"]).toContain(retry.status);
        expect(retry.result).toEqual({ type: "forkAssistant", sessionId: childSessionId });
        expect(await sessionsIndexIds(booted, paths.source)).toEqual(
          [parentId, childSessionId].sort(),
        );
      } finally {
        await booted.close();
      }
    });
  },
);
