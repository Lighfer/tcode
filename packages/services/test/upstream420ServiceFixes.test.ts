import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ModelSelectionView } from "@tcode/provider";
import {
  buildRemoteWorkspaceIdentity,
  createDynamicWorkflowClientConfig,
  type DynamicWorkflowMode,
} from "@tcode/shared";
import { setDataBaseDir } from "../src/paths.js";
import { TaskIndexRepo } from "../src/session/taskIndexRepo.js";
import { createTCodeAgentService } from "../src/tcode-agent/tcodeAgentService.js";

interface RpcLogEntry {
  method?: string;
  params?: Record<string, unknown>;
  event?: string;
  enabled?: boolean;
  at?: number;
}

function buildFakeAgentScript(params: {
  rpcLogPath: string;
  releasePath: string;
  genUiContext: boolean;
}): string {
  return `
import { appendFileSync, existsSync } from "node:fs";
import readline from "node:readline";

const rpcLogPath = ${JSON.stringify(params.rpcLogPath)};
const releasePath = ${JSON.stringify(params.releasePath)};
const genUiContext = ${JSON.stringify(params.genUiContext)};
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

function record(entry) {
  appendFileSync(rpcLogPath, JSON.stringify({ ...entry, at: Date.now() }) + "\\n");
}
function reply(msg, result) {
  process.stdout.write(JSON.stringify({ id: msg.id, result }) + "\\n");
}
function replyMethodNotFound(msg) {
  process.stdout.write(
    JSON.stringify({
      id: msg.id,
      error: { code: -32601, message: "Method not found: " + msg.method },
    }) + "\\n",
  );
}

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (typeof msg.id === "undefined") return;
  record({ method: msg.method, params: msg.params });

  if (msg.method === "runtime/capabilities") {
    const hostCaps = msg.params?.hostCapabilities ?? {};
    reply(msg, {
      pluginDiscoveryUi: true,
      sessionLifecycleWorkspace: true,
      sessionDirectorySource: Boolean(hostCaps.sessionDirectorySource),
      sessionWorkspaceRouting: Boolean(hostCaps.sessionWorkspaceRouting),
      independentPlanState: true,
      ...(genUiContext ? { genUiContext: true } : {}),
      worktreeCwd: true,
      extensionInputSource: true,
      conversationQuoteComment: true,
    });
    return;
  }

  if (msg.method === "v4/command" && genUiContext) {
    reply(msg, {
      commandId: msg.params.commandId,
      status: "accepted",
      revisionAtDecision: 1,
      result: {
        type: "inputAccepted",
        delivery: "queue",
        inputId: "input-accepted",
      },
    });
    return;
  }

  if (msg.method === "workspace/updateInteractionPreferences") {
    reply(msg, {
      workspace: msg.params.workspace,
      askUserQuestionAutoResolutionEnabled: false,
      snoozedInteractionCount: 0,
    });
    return;
  }

  if (msg.method === "workspace/updateDynamicWorkflowPolicy") {
    const enabled = msg.params?.enabled === true;
    if (!enabled) {
      record({ event: "policy-waiting" });
      const timer = setInterval(() => {
        if (!existsSync(releasePath)) return;
        clearInterval(timer);
        record({ event: "policy-response", enabled: false });
        reply(msg, { workspace: msg.params.workspace, enabled: false });
      }, 10);
      return;
    }
    record({ event: "policy-response", enabled: true });
    reply(msg, { workspace: msg.params.workspace, enabled: true });
    return;
  }

  if (msg.method === "v4/conversation/subscribe") {
    reply(msg, {
      ack: { subscriptionId: "sub-upstream420-1", mode: "snapshot", logEpoch: "epoch-1" },
    });
    return;
  }

  replyMethodNotFound(msg);
});
`;
}

function createReadyModelSelectionView(): ModelSelectionView {
  return {
    revision: 1,
    providers: [
      {
        providerId: "p-test",
        providerName: "Test Provider",
        templateId: "test-template",
        config: {} as ModelSelectionView["providers"][number]["config"],
        models: [
          {
            modelId: "m-test",
            config: {} as ModelSelectionView["providers"][number]["models"][number]["config"],
          },
        ],
      },
    ],
  };
}

async function readRpcLog(path: string): Promise<RpcLogEntry[]> {
  try {
    const content = await readFile(path, "utf8");
    return content
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RpcLogEntry);
  } catch {
    return [];
  }
}

async function waitFor(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs = 5000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("等待条件超时");
}

async function createFixture(
  options: {
    withWorkflow?: boolean;
    genUiContext?: boolean;
    forwardDynamicWorkflowUserMode?: (
      mode: DynamicWorkflowMode | undefined,
    ) => void | Promise<void>;
  } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "tcode-upstream420-"));
  const workspacePath = join(dir, "workspace");
  await mkdir(workspacePath, { recursive: true });
  setDataBaseDir(dir);
  const rpcLogPath = join(dir, "rpc.jsonl");
  const releasePath = join(dir, "release-policy");
  const agentScript = join(dir, "fake-agent.mjs");
  await writeFile(
    agentScript,
    buildFakeAgentScript({
      rpcLogPath,
      releasePath,
      genUiContext: options.genUiContext === true,
    }),
    "utf8",
  );
  let currentMode: DynamicWorkflowMode | undefined = "onDemand";
  const service = createTCodeAgentService({
    spawnFallbackCwd: dir,
    resolveSessionDirectories: async () => [],
    ...(options.withWorkflow
      ? {
          resolveDynamicWorkflowClientConfig: async () =>
            createDynamicWorkflowClientConfig("onDemand", "default"),
          resolveDynamicWorkflowUserMode: async () => currentMode,
          ...(options.forwardDynamicWorkflowUserMode
            ? { forwardDynamicWorkflowUserMode: options.forwardDynamicWorkflowUserMode }
            : {}),
        }
      : {}),
    modelSelectionReadinessSource: {
      async getView() {
        return createReadyModelSelectionView();
      },
    },
    commandResolver: (ctx) => ({
      command: process.execPath,
      args: [agentScript],
      cwd: ctx.workspacePath,
      supportsStorageStartup: false,
    }),
  });
  return {
    dir,
    workspacePath,
    rpcLogPath,
    releasePath,
    service,
    setMode(mode: DynamicWorkflowMode | undefined) {
      currentMode = mode;
    },
    async cleanup() {
      await service.disposeAllAndWait();
      setDataBaseDir(null);
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test("动态工作流策略重发挂起时，createSession、V4 信封与 readPresentation 都在其落地后才发送", async () => {
  const fixture = await createFixture({ withWorkflow: true });
  const { workspacePath, rpcLogPath, releasePath, service } = fixture;
  try {
    // 首次只读调用启动客户端，并等待初始策略（onDemand）同步完成。
    await assert.rejects(
      service.readWorkspacePresentation({ workspacePath }),
      /Method not found: workspace\/readPresentation/u,
    );
    const initialEntries = await readRpcLog(rpcLogPath);
    const initialPolicyIndex = initialEntries.findIndex(
      (entry) =>
        entry.method === "workspace/updateDynamicWorkflowPolicy" && entry.params?.enabled === true,
    );
    const initialReadIndex = initialEntries.findIndex(
      (entry) => entry.method === "workspace/readPresentation",
    );
    assert.ok(initialPolicyIndex >= 0, "客户端启动应完成初始策略同步");
    assert.ok(initialReadIndex > initialPolicyIndex, "目录读取应在初始策略之后");

    // 切换为关闭：假 CLI 挂起新的策略重发，sync 调用本身必须立即返回。
    fixture.setMode("disabled");
    const beforeSwitch = (await readRpcLog(rpcLogPath)).length;
    await service.syncDynamicWorkflowUserMode({ mode: "disabled" });
    await waitFor(async () =>
      (await readRpcLog(rpcLogPath))
        .slice(beforeSwitch)
        .some((entry) => entry.event === "policy-waiting"),
    );

    const sessionCreatePromise = service.createSession({ workspacePath }).catch((error) => error);
    const readPromise = service
      .readWorkspacePresentation({ workspacePath })
      .catch((error) => error);
    const v4Envelope = {
      commandId: "cmd-create-session-420",
      clientId: "client-test",
      sessionId: null,
      type: "createSession",
      issuedAt: Date.now(),
      payload: { workspaceId: "ws-key", firstInput: { text: "hello" } },
    };
    const v4Promise = service
      .sendConversationCommandV4({ workspacePath, envelope: v4Envelope as never })
      .catch((error) => error);

    await new Promise((resolve) => setTimeout(resolve, 200));
    const whileHeld = (await readRpcLog(rpcLogPath)).slice(beforeSwitch);
    assert.equal(
      whileHeld.filter((entry) => entry.method === "session/create").length,
      0,
      "策略未落地前不得发送 session/create",
    );
    assert.equal(
      whileHeld.filter((entry) => entry.method === "workspace/readPresentation").length,
      0,
      "策略未落地前不得发送 workspace/readPresentation",
    );
    assert.equal(
      whileHeld.filter((entry) => entry.params?.commandId === "cmd-create-session-420").length,
      0,
      "策略未落地前不得发送 V4 createSession 信封",
    );

    await writeFile(releasePath, "release", "utf8");
    const [sessionCreateResult, readResult, v4Result] = await Promise.all([
      sessionCreatePromise,
      readPromise,
      v4Promise,
    ]);
    assert.ok(sessionCreateResult instanceof Error);
    assert.ok(readResult instanceof Error);
    assert.ok(v4Result instanceof Error);

    const entries = await readRpcLog(rpcLogPath);
    const policyResponseIndex = entries.findIndex(
      (entry, index) => index >= beforeSwitch && entry.event === "policy-response",
    );
    const sessionCreateIndex = entries.findIndex(
      (entry, index) => index >= beforeSwitch && entry.method === "session/create",
    );
    const readIndex = entries.findIndex(
      (entry, index) => index >= beforeSwitch && entry.method === "workspace/readPresentation",
    );
    const v4Index = entries.findIndex(
      (entry, index) =>
        index >= beforeSwitch && entry.params?.commandId === "cmd-create-session-420",
    );
    assert.ok(policyResponseIndex >= 0, "策略重发应答应被记录");
    assert.ok(sessionCreateIndex > policyResponseIndex, "session/create 必须排在策略应答之后");
    assert.ok(readIndex > policyResponseIndex, "workspace/readPresentation 必须排在策略应答之后");
    assert.ok(v4Index > policyResponseIndex, "V4 createSession 信封必须排在策略应答之后");

    const v4Entry = entries[v4Index]!;
    assert.equal(v4Entry.params?.type, "createSession", "V4 命令请求应携带原始信封");
    const v4Payload = (v4Entry.params?.payload ?? {}) as Record<string, unknown>;
    assert.equal(v4Payload.dynamicWorkflowEnabled, false, "关闭模式下不应启用工作流工具面");
  } finally {
    await fixture.cleanup();
  }
});

test("本机动态工作流同步以设置文件为准，并等待远程转发结束后才返回", async () => {
  let started!: () => void;
  let release!: () => void;
  const forwardStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const releaseForward = new Promise<void>((resolve) => {
    release = resolve;
  });
  const forwarded: Array<DynamicWorkflowMode | undefined> = [];
  const fixture = await createFixture({
    withWorkflow: true,
    forwardDynamicWorkflowUserMode: async (mode) => {
      forwarded.push(mode);
      if (forwarded.length === 1) {
        started();
        await releaseForward;
      }
    },
  });
  const { service } = fixture;
  fixture.setMode("disabled");
  let settled = false;
  const syncing = service.syncDynamicWorkflowUserMode({ mode: "alwaysOn" }).then(() => {
    settled = true;
  });
  try {
    await forwardStarted;
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(forwarded, ["disabled"], "转发必须使用设置权威的当前值");
    assert.equal(settled, false, "远程转发完成前本地同步不能返回");
    assert.equal((await service.getDynamicWorkflowClientConfig()).mode, "disabled");

    release();
    await syncing;
    assert.equal(settled, true);

    fixture.setMode(undefined);
    await service.syncDynamicWorkflowUserMode({});
    assert.deepEqual(forwarded, ["disabled", undefined], "跟随默认必须转发重置语义");
  } finally {
    release();
    await syncing.catch(() => undefined);
    await fixture.cleanup();
  }
});

test("远程 identity 无 remoteSessionId 时冷恢复注入 workspace，旧主链 remoteSessionId 仍省略", async () => {
  const fixture = await createFixture();
  const { workspacePath, rpcLogPath, service } = fixture;
  const remoteIdentity = buildRemoteWorkspaceIdentity(workspacePath, {
    kind: "ssh",
    host: "dev-host",
    port: 22,
    username: "alice",
  });
  try {
    await assert.rejects(
      service.conversationPlansV4({
        workspacePath,
        workspaceIdentity: remoteIdentity,
        sessionId: "sess-remote-cold-1",
      } as never),
    );
    const directEntries = await readRpcLog(rpcLogPath);
    const directEntry = directEntries.find(
      (entry) => entry.params?.sessionId === "sess-remote-cold-1",
    );
    assert.ok(directEntry, "应发送 conversationPlans 请求");
    const directWorkspace = directEntry.params?.workspace as Record<string, unknown> | undefined;
    assert.equal(directWorkspace?.workspacePath, workspacePath);
    assert.equal(directWorkspace?.workspaceIdentity, remoteIdentity);
    assert.equal(directWorkspace?.workspaceKey, remoteIdentity);

    await assert.rejects(
      service.conversationPlansV4({
        workspacePath,
        workspaceIdentity: remoteIdentity,
        remoteSessionId: "remote-session-legacy-1",
        sessionId: "sess-remote-cold-2",
      } as never),
    );
    const legacyEntries = await readRpcLog(rpcLogPath);
    const legacyEntry = legacyEntries.find(
      (entry) => entry.params?.sessionId === "sess-remote-cold-2",
    );
    assert.ok(legacyEntry, "应发送旧主链 conversationPlans 请求");
    assert.equal(
      legacyEntry.params?.workspace,
      undefined,
      "经旧主链 remoteSessionId 转发的请求不注入 workspace",
    );
  } finally {
    await fixture.cleanup();
  }
});

test("远程 identity 的 worktree 任务通过 workspaceIdentity 进入 sessions-index 的 worktreeSessionIds", async () => {
  const fixture = await createFixture();
  const { dir, workspacePath, rpcLogPath, service } = fixture;
  const remoteIdentity = buildRemoteWorkspaceIdentity(workspacePath, {
    kind: "ssh",
    host: "dev-host",
    port: 22,
    username: "alice",
  });
  const taskIndexRepo = new TaskIndexRepo();
  try {
    await taskIndexRepo.syncTaskMeta({
      meta: {
        taskId: "wt-remote-task-1",
        traceId: "trace-wt-1" as never,
        workspacePath,
        workspaceIdentity: remoteIdentity,
        worktreeRoot: join(dir, "worktrees", "w-1"),
        title: "Remote worktree task",
        mode: "build",
        provider: "glm",
        status: "completed",
        createdAt: 100,
        updatedAt: 200,
      },
    });
    await service.subscribeSessionsIndexV4({
      workspacePath,
      workspaceIdentity: remoteIdentity,
    } as never);
    const entries = await readRpcLog(rpcLogPath);
    const subscribeEntry = entries.find((entry) => entry.method === "v4/conversation/subscribe");
    assert.ok(subscribeEntry, "应发送 sessions-index 订阅");
    const worktreeSessionIds = subscribeEntry.params?.worktreeSessionIds;
    assert.ok(Array.isArray(worktreeSessionIds), "应携带 worktreeSessionIds");
    assert.ok(
      worktreeSessionIds.includes("wt-remote-task-1"),
      "远程 identity 的 worktree 任务应出现在 worktreeSessionIds 中",
    );
  } finally {
    taskIndexRepo.close();
    await fixture.cleanup();
  }
});

test("旧 CLI 缺少 genUiContext 能力时，发送与编辑在命令发出前均被拒绝", async () => {
  const fixture = await createFixture({ genUiContext: false });
  const { workspacePath, rpcLogPath, service } = fixture;
  const genUiContext = [{ path: "/project/example.html", state: { stage: "entry" } }];
  try {
    await assert.rejects(
      service.sendConversationCommandV4({
        workspacePath,
        envelope: {
          commandId: "cmd-genui-send-old",
          clientId: "client-test",
          sessionId: "session-test",
          type: "sendText",
          issuedAt: Date.now(),
          payload: { text: "hello", genUiContext },
        },
      } as never),
      /proto\.genUiContextUnsupported/u,
    );
    await assert.rejects(
      service.sendConversationCommandV4({
        workspacePath,
        envelope: {
          commandId: "cmd-genui-edit-old",
          clientId: "client-test",
          sessionId: "session-test",
          type: "editUserQuery",
          issuedAt: Date.now(),
          payload: {
            target: { rowId: "row-1", entityId: "entity-1" },
            newText: "edited",
            replacementKind: "sendText",
            genUiContext,
          },
        },
      } as never),
      /proto\.genUiContextUnsupported/u,
    );
    const entries = await readRpcLog(rpcLogPath);
    assert.ok(
      entries.some((entry) => entry.method === "runtime/capabilities"),
      "应在执行端能力协商后判定不支持",
    );
    assert.equal(
      entries.filter((entry) => entry.method === "v4/command").length,
      0,
      "旧 CLI 不支持 Gen UI 状态时不得发出任何命令",
    );
  } finally {
    await fixture.cleanup();
  }
});

test("新 CLI 声明 genUiContext 能力后，编辑保留 Gen UI 状态并正常提交", async () => {
  const fixture = await createFixture({ genUiContext: true });
  const { workspacePath, rpcLogPath, service } = fixture;
  const genUiContext = [{ path: "/project/example.html", state: { stage: "entry" } }];
  try {
    const ack = await service.sendConversationCommandV4({
      workspacePath,
      envelope: {
        commandId: "cmd-genui-edit-new",
        clientId: "client-test",
        sessionId: "session-test",
        type: "editUserQuery",
        issuedAt: Date.now(),
        payload: {
          target: { rowId: "row-1", entityId: "entity-1" },
          newText: "edited",
          replacementKind: "sendText",
          genUiContext,
        },
      },
    } as never);
    assert.equal(ack.status, "accepted");
    const entries = await readRpcLog(rpcLogPath);
    const command = entries.find((entry) => entry.method === "v4/command");
    assert.ok(command, "声明能力后应发送 V4 命令");
    const payload = command.params?.payload as { genUiContext?: unknown } | undefined;
    assert.deepEqual(payload?.genUiContext, genUiContext);
  } finally {
    await fixture.cleanup();
  }
});
