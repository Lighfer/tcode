import assert from "node:assert/strict";
import test from "node:test";
import type { CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";
import { applyCommandContextToRecord } from "./command-context.js";
import { V4CommandExecutor } from "./executor.js";
import { selectionSideSessionHandlers } from "./handlers/selection-side-session.js";
import { sessionMgmtHandlers } from "./handlers/session-mgmt.js";
import type { V4CommandCoreHost, V4SessionRecordView } from "./types.js";

function createEnvelope(overrides: Partial<CommandEnvelope> = {}): CommandEnvelope {
  return {
    baseRevision: 0,
    clientId: "client-1",
    commandId: "command-1",
    issuedAt: 1,
    payload: { title: "新标题" },
    sessionId: "session-1",
    type: "renameSession",
    ...overrides,
  } as CommandEnvelope;
}

/** 只含 renameSession 需要的最小字段；projectName 由被测代码写入。 */
function createRecord(initialProjectName?: string): V4SessionRecordView {
  return {
    app: {
      sessionId: "session-1",
      runtime: { setCustomSessionTitle: async () => undefined },
    },
    traceContext: {},
    persistence: "immediate",
    workspace: { workspacePath: "C:/work/demo" },
    ...(initialProjectName === undefined ? {} : { projectName: initialProjectName }),
  } as unknown as V4SessionRecordView;
}

function createHost(records: Record<string, V4SessionRecordView>): V4CommandCoreHost {
  return {
    getRecord: (sessionId: string) => records[sessionId],
  } as unknown as V4CommandCoreHost;
}

test("信封带项目名时写入会话记录", () => {
  const record = createRecord();

  applyCommandContextToRecord(record, { projectName: "智能文档解析" });

  assert.equal(record.projectName, "智能文档解析");
});

test("信封没有 context，或 context 没有项目名时清除旧项目名", () => {
  const withoutContext = createRecord("旧项目");
  const withoutName = createRecord("旧项目");

  applyCommandContextToRecord(withoutContext, undefined);
  applyCommandContextToRecord(withoutName, {});

  assert.equal("projectName" in withoutContext, false);
  assert.equal("projectName" in withoutName, false);
});

test("命令执行器在分发前按信封更新已有会话的项目名，后一条命令覆盖前一条", async () => {
  const record = createRecord();
  const executor = new V4CommandExecutor(createHost({ "session-1": record }));

  await executor.execute(createEnvelope({ context: { projectName: "项目甲" } }));
  assert.equal(record.projectName, "项目甲");

  await executor.execute(
    createEnvelope({ commandId: "command-2", context: { projectName: "项目乙" } }),
  );
  assert.equal(record.projectName, "项目乙");

  // 用户把会话移出项目：Host 不再附带项目名，旧值必须被清除。
  await executor.execute(createEnvelope({ commandId: "command-3" }));
  assert.equal("projectName" in record, false);
});

test("队列自动提升是 CLI 内部发起的旧信封，不改写项目名", async () => {
  const record = createRecord("最新项目");
  const executor = new V4CommandExecutor(createHost({ "session-1": record }));

  await executor.execute(
    createEnvelope({ commandId: "auto-1", context: { projectName: "入队时的旧项目" } }),
    undefined,
    { autoDrainPromotion: true },
  );

  assert.equal(record.projectName, "最新项目");
});

test("信封指向的会话不在注册表时，命令照常交给处理器报错，不因项目名另行失败", async () => {
  const executor = new V4CommandExecutor(createHost({}));

  await assert.rejects(
    executor.execute(createEnvelope({ context: { projectName: "项目甲" } })),
    /v4 command session not found: session-1/u,
  );
});

test("新建会话在首条输入准入前就写入项目名，首个模型请求即可带上", async () => {
  const record = createRecord();
  let projectNameAtAdmission: string | undefined;
  const sentinel = new Error("停在首条输入准入处");
  const host = {
    getRecord: (sessionId: string) => (sessionId === "session-new" ? record : undefined),
    createSessionRecord: async () => ({ sessionId: "session-new" }),
    admitInputCommand: async () => {
      projectNameAtAdmission = record.projectName;
      throw sentinel;
    },
  } as unknown as V4CommandCoreHost;
  const envelope = createEnvelope({
    sessionId: null,
    type: "createSession",
    payload: {
      sessionId: "session-new",
      workspaceId: "C:/work/demo",
      firstInput: { text: "你好" },
    },
    context: { projectName: "智能文档解析" },
  });

  await assert.rejects(sessionMgmtHandlers.createSession(host, envelope), sentinel);

  assert.equal(projectNameAtAdmission, "智能文档解析");
});

test("划词侧聊的新会话继承来源会话的项目名，首条输入的模型请求即可带上", async () => {
  const parent = createRecord();
  const child = createRecord();
  let childProjectNameAtAdmission: string | undefined;
  const sentinel = new Error("停在首条输入准入处");
  const host = {
    getRecord: (sessionId: string) =>
      sessionId === "session-1" ? parent : sessionId === "session-side" ? child : undefined,
    createSelectionSideSession: async () => ({ sessionId: "session-side" }),
    admitInputCommand: async () => {
      childProjectNameAtAdmission = child.projectName;
      throw sentinel;
    },
  } as unknown as V4CommandCoreHost;
  const envelope = createEnvelope({
    type: "createSelectionSideSession",
    payload: { firstInput: { text: "解释这段" } },
    context: { projectName: "智能文档解析" },
  });

  await assert.rejects(
    selectionSideSessionHandlers.createSelectionSideSession(host, envelope),
    sentinel,
  );

  assert.equal(childProjectNameAtAdmission, "智能文档解析");
});
