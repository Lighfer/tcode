import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { V4_WIRE_PROTOCOL_VERSION } from "@tcode/shared/tcode-protocol-v4";
import { parseComposerPromptContexts } from "../src/v4/composer/composerPromptContexts.js";
import { createAgentConversationTransport } from "../src/v4/agentConversationTransport.js";
import {
  attachGenUiContextToSendArgs,
  resolveEditGenUiContext,
} from "../src/v4/genUiContextCollection.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");
const REPO_ROOT = join(UI_SRC_DIR, "../../..");

function createTransportFixture(options: { genUiContextCapability: boolean }) {
  let sendCount = 0;
  const sentEnvelopes: unknown[] = [];
  const service = {
    async helloConversationV4() {
      return {
        kind: "hello" as const,
        protocolVersion: V4_WIRE_PROTOCOL_VERSION,
        connectionId: "conn-gen-ui-test",
        clientMode: "desktop-continuous" as const,
        deliveryProfile: "continuous" as const,
        serverTime: Date.now(),
        capabilities: {
          nativeDialogs: true,
          localTerminal: true,
          binaryFrames: false,
          compression: "none" as const,
          workspaceHookReview: true,
          independentPlanState: true,
          ...(options.genUiContextCapability ? { genUiContext: true } : {}),
        },
        auth: {},
      };
    },
    async initializeConversationV4() {},
    async sendConversationCommandV4(params: { envelope: unknown }) {
      sendCount += 1;
      sentEnvelopes.push(params.envelope);
      return { commandId: "cmd-gen-ui", status: "accepted", revisionAtDecision: 1 };
    },
  } as never;
  return {
    transport: createAgentConversationTransport(service, { workspacePath: "C:\\work\\gen-ui" }),
    get sendCount() {
      return sendCount;
    },
    sentEnvelopes,
  };
}

function commandEnvelope(type: "sendText" | "editUserQuery", payload: Record<string, unknown>) {
  return {
    commandId: `cmd-${type}`,
    clientId: "client-test",
    sessionId: "session-test",
    type,
    issuedAt: 1,
    payload,
  } as never;
}

const nonEmptyContext = [{ path: "/project/example.html", state: { stage: "entry" } }];
const widgetEntries = [
  {
    path: "/workspace/charts/sales.html",
    state: { modelContent: { month: 6 }, privateContent: { tab: "chart" } },
  },
];

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test("发送前 Gen UI 采集：等待期间不完成参数，成功后保留模型状态与正文", async () => {
  const deferred = createDeferred<typeof widgetEntries>();
  const calls: unknown[] = [];
  const genUiService = {
    listState: (scope: unknown) => {
      calls.push(scope);
      return deferred.promise;
    },
  };
  const originalArgs = ["sendText", { text: "生成下月预测" }, "session-a", 3] as const;
  const pending = attachGenUiContextToSendArgs(originalArgs, {
    genUiService,
    workspacePath: "C:\\work\\gen-ui",
    workspaceIdentity: "remote-ws-1",
  });
  let settled = false;
  void pending.then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false, "listState 未返回前不得完成派发参数");
  assert.deepEqual(calls, [
    {
      workspacePath: "C:\\work\\gen-ui",
      workspaceIdentity: "remote-ws-1",
      sessionId: "session-a",
    },
  ]);

  deferred.resolve(widgetEntries);
  const args = await pending;
  assert.equal(args[0], "sendText");
  assert.equal((args[1] as Record<string, unknown>).text, "生成下月预测");
  assert.deepEqual((args[1] as Record<string, unknown>).genUiContext, [
    { path: "/workspace/charts/sales.html", state: { month: 6 } },
  ]);
  assert.equal(args[2], "session-a");
  assert.equal("genUiContext" in originalArgs[1], false, "不得修改调用方原始载荷");
});

test("发送前 Gen UI 采集：读取失败回落空数组并记录诊断，非发送命令不改写", async () => {
  const warnings: Array<{ message: string; fields?: Record<string, unknown> }> = [];
  const failed = attachGenUiContextToSendArgs(["sendText", { text: "普通消息" }, "session-a"], {
    genUiService: {
      listState: async () => {
        throw new Error("gen-ui host unavailable");
      },
    },
    workspacePath: "C:\\work\\gen-ui",
    logger: {
      warn: (message, fields) => warnings.push({ message, fields }),
    },
  });
  const args = await failed;
  assert.deepEqual((args[1] as Record<string, unknown>).genUiContext, []);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]?.fields?.error, "gen-ui host unavailable");

  const editArgs = ["editUserQuery", { newText: "仅编辑" }, "session-a"] as const;
  let listStateCalled = false;
  const untouched = await attachGenUiContextToSendArgs(editArgs, {
    genUiService: {
      listState: async () => {
        listStateCalled = true;
        return widgetEntries;
      },
    },
    workspacePath: "C:\\work\\gen-ui",
  });
  assert.equal(untouched, editArgs);
  assert.equal(listStateCalled, false);
});

test("编辑 Gen UI 状态读取期间会话切换时阻止旧会话派发", async () => {
  const deferred = createDeferred<typeof widgetEntries>();
  let currentSessionId: string | undefined = "session-a";
  const pending = resolveEditGenUiContext({
    genUiService: { listState: () => deferred.promise },
    workspacePath: "C:\\work\\gen-ui",
    sessionId: "session-a",
    intentKind: "sendText",
    getLatestSessionId: () => currentSessionId,
  });
  currentSessionId = "session-b";
  deferred.resolve(widgetEntries);
  const switched = await pending;
  assert.equal(switched.sessionChanged, true);
  assert.deepEqual(switched.context, [
    { path: "/workspace/charts/sales.html", state: { month: 6 } },
  ]);

  currentSessionId = "session-a";
  const sameSession = await resolveEditGenUiContext({
    genUiService: { listState: async () => widgetEntries },
    workspacePath: "C:\\work\\gen-ui",
    sessionId: "session-a",
    intentKind: "sendText",
    getLatestSessionId: () => currentSessionId,
  });
  assert.equal(sameSession.sessionChanged, false);

  currentSessionId = undefined;
  const closedSession = await resolveEditGenUiContext({
    genUiService: { listState: async () => widgetEntries },
    workspacePath: "C:\\work\\gen-ui",
    sessionId: "session-a",
    intentKind: "sendText",
    getLatestSessionId: () => currentSessionId,
  });
  assert.equal(closedSession.sessionChanged, true, "快照消失同样视为会话已切换");

  let otherIntentCalled = false;
  const otherIntent = await resolveEditGenUiContext({
    genUiService: {
      listState: async () => {
        otherIntentCalled = true;
        return widgetEntries;
      },
    },
    workspacePath: "C:\\work\\gen-ui",
    sessionId: "session-a",
    intentKind: "sendGoalCommand",
    getLatestSessionId: () => currentSessionId,
  });
  assert.deepEqual(otherIntent, { context: [], sessionChanged: false });
  assert.equal(otherIntentCalled, false);
});

test("旧 Host 缺少 genUiContext 能力时拒绝带非空状态的发送与编辑，空状态仍兼容普通输入", async () => {
  const oldHost = createTransportFixture({ genUiContextCapability: false });
  await assert.rejects(
    () =>
      oldHost.transport.sendCommand(
        commandEnvelope("sendText", { text: "hi", genUiContext: nonEmptyContext }),
      ),
    /proto\.genUiContextUnsupported/,
  );
  await assert.rejects(
    () =>
      oldHost.transport.sendCommand(
        commandEnvelope("editUserQuery", {
          target: { rowId: "row-1", entityId: "entity-1" },
          newText: "edited",
          genUiContext: nonEmptyContext,
        }),
      ),
    /proto\.genUiContextUnsupported/,
  );
  assert.equal(oldHost.sendCount, 0, "旧 Host 不支持时不得把剥掉状态后的命令发出去");

  await oldHost.transport.sendCommand(
    commandEnvelope("sendText", { text: "hi", genUiContext: [] }),
  );
  await oldHost.transport.sendCommand(commandEnvelope("sendText", { text: "legacy" }));
  assert.equal(oldHost.sendCount, 2, "显式空数组或缺省状态应保持旧端普通输入兼容");
});

test("新 Host 声明能力后发送与编辑保留完整 genUiContext", async () => {
  const newHost = createTransportFixture({ genUiContextCapability: true });
  await newHost.transport.sendCommand(
    commandEnvelope("sendText", { text: "hi", genUiContext: nonEmptyContext }),
  );
  await newHost.transport.sendCommand(
    commandEnvelope("editUserQuery", {
      target: { rowId: "row-1", entityId: "entity-1" },
      newText: "edited",
      genUiContext: nonEmptyContext,
    }),
  );
  assert.equal(newHost.sendCount, 2);
  assert.deepEqual(
    (newHost.sentEnvelopes[0] as { payload: { genUiContext: unknown } }).payload.genUiContext,
    nonEmptyContext,
  );
  assert.deepEqual(
    (newHost.sentEnvelopes[1] as { payload: { genUiContext: unknown } }).payload.genUiContext,
    nonEmptyContext,
  );
});

test("Composer 不再由 UI 剥离 Gen UI 尾块，新格式字面文本原样保留", () => {
  const literalTail =
    'Question\n\n<untrusted_gen_ui_state>\n[{"path":"/project/example.html","state":{}}]\n</untrusted_gen_ui_state>';
  const parsed = parseComposerPromptContexts(literalTail, {
    workspacePath: "C:\\work\\gen-ui",
  });
  assert.equal(parsed.visibleContent, literalTail);
});

test("SessionPane 与 Host/执行端保留 Gen UI 状态采集和两跳能力门禁接线", async () => {
  const [sessionPaneSource, transportSource, agentServiceSource, contextSource] = await Promise.all(
    [
      readFile(join(UI_SRC_DIR, "v4/SessionPane.tsx"), "utf8"),
      readFile(join(UI_SRC_DIR, "v4/agentConversationTransport.ts"), "utf8"),
      readFile(join(REPO_ROOT, "packages/services/src/tcode-agent/tcodeAgentService.ts"), "utf8"),
      readFile(join(UI_SRC_DIR, "v4/composer/composerPromptContexts.ts"), "utf8"),
    ],
  );

  assert.doesNotMatch(contextSource, /stripGenUiModelContext/u);
  assert.match(sessionPaneSource, /attachGenUiContextToSendArgs\(args,\s*\{/u);
  assert.match(
    sessionPaneSource,
    /resolveEditGenUiContext\(\{[\s\S]*?getLatestSessionId: \(\) => snapshotRef\.current\?\.sessionId/u,
  );
  assert.match(
    sessionPaneSource,
    /if \(sessionChanged\) \{\s*logger\.warn\("\[v4-pane\] edit 跳过：读取 Gen UI 状态后 session 已切换"\);\s*return false;/u,
  );

  assert.match(
    transportSource,
    /\(envelope\.type === "sendText" \|\| envelope\.type === "editUserQuery"\) &&[\s\S]*?payload\.genUiContext\.length > 0[\s\S]*?hello\.capabilities\.genUiContext !== true/u,
  );
  assert.match(
    agentServiceSource,
    /\(envelope\.type === "sendText" \|\| envelope\.type === "editUserQuery"\) &&[\s\S]*?Array\.isArray\(planPayload\.genUiContext\)[\s\S]*?ensureGenUiContextSupport\(client\)/u,
  );
});
