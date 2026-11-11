import assert from "node:assert/strict";
import test from "node:test";
import {
  COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH,
  type CommandEnvelope,
} from "@tcode/shared/tcode-protocol-v4";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { attachSessionProjectContext } from "./sessionProjectContext.js";
import type { TCodeAgentSessionTarget } from "./tcodeAgent.js";

const workspace = { workspacePath: "/workspace/demo", workspaceIdentity: "identity-demo" };

function sendTextEnvelope(extra: Partial<CommandEnvelope> = {}): CommandEnvelope {
  return {
    commandId: "command-1",
    clientId: "client-1",
    sessionId: "session-existing",
    type: "sendText",
    payload: { text: "你好" },
    issuedAt: 1,
    ...extra,
  };
}

function createSessionEnvelope(sessionId: string | undefined): CommandEnvelope {
  return {
    commandId: "command-create",
    clientId: "client-1",
    sessionId: null,
    type: "createSession",
    payload: { workspaceId: "workspace-key", ...(sessionId ? { sessionId } : {}) },
    issuedAt: 1,
  };
}

function captureLogger() {
  const warnings: unknown[][] = [];
  const logger = createServiceLogger("test", {
    pid: 1,
    sink: { log() {}, error() {}, warn: (...args) => warnings.push(args) },
  });
  return { logger, warnings };
}

test("已有会话命令：按 envelope.sessionId 查询，并把项目名写入 context", async () => {
  const queried: TCodeAgentSessionTarget[] = [];
  const { logger } = captureLogger();
  // 真实调用参数里还带着信封和项目归属，解析器只应拿到目标身份。
  const callParams = {
    ...workspace,
    remoteSessionId: "remote-1",
    envelope: sendTextEnvelope(),
    projectId: "project-from-caller",
  };

  const result = await attachSessionProjectContext({
    envelope: callParams.envelope,
    target: callParams,
    resolveSessionProjectName: async (target) => {
      queried.push(target);
      return "智能文档解析";
    },
    logger,
  });

  assert.deepEqual(result.context, { projectName: "智能文档解析" });
  assert.deepEqual(queried, [
    { ...workspace, remoteSessionId: "remote-1", sessionId: "session-existing" },
  ]);
  assert.equal(result.type, "sendText");
  assert.deepEqual(result.payload, { text: "你好" });
});

test("新建会话命令：按 payload.sessionId（预留后的稳定会话 ID）查询", async () => {
  const queried: string[] = [];
  const { logger } = captureLogger();

  const result = await attachSessionProjectContext({
    envelope: createSessionEnvelope("session-derived"),
    target: workspace,
    resolveSessionProjectName: async (target) => {
      queried.push(target.sessionId);
      return "新项目";
    },
    logger,
  });

  assert.deepEqual(queried, ["session-derived"]);
  assert.deepEqual(result.context, { projectName: "新项目" });
});

test("会话没有所属项目：不带 context", async () => {
  const { logger } = captureLogger();

  const result = await attachSessionProjectContext({
    envelope: sendTextEnvelope(),
    target: workspace,
    resolveSessionProjectName: async () => null,
    logger,
  });

  assert.equal("context" in result, false);
});

test("调用方自带的 context 一律丢弃：Host 才是唯一写入者，有项目时覆盖，无项目时移除", async () => {
  const { logger } = captureLogger();
  const forged = sendTextEnvelope({ context: { projectName: "伪造的项目" } });

  const withProject = await attachSessionProjectContext({
    envelope: forged,
    target: workspace,
    resolveSessionProjectName: async () => "真实项目",
    logger,
  });
  const withoutProject = await attachSessionProjectContext({
    envelope: forged,
    target: workspace,
    resolveSessionProjectName: async () => null,
    logger,
  });

  assert.deepEqual(withProject.context, { projectName: "真实项目" });
  assert.equal("context" in withoutProject, false);
});

test("Host 没有注入解析器时同样丢弃调用方自带的 context", async () => {
  const { logger } = captureLogger();

  const result = await attachSessionProjectContext({
    envelope: sendTextEnvelope({ context: { projectName: "伪造的项目" } }),
    target: workspace,
    logger,
  });

  assert.equal("context" in result, false);
});

test("信封没有会话 ID（例如未带 sessionId 的新建命令）时不查询，也不带 context", async () => {
  let queried = 0;
  const { logger } = captureLogger();

  const result = await attachSessionProjectContext({
    envelope: createSessionEnvelope(undefined),
    target: workspace,
    resolveSessionProjectName: async () => {
      queried += 1;
      return "不应出现";
    },
    logger,
  });

  assert.equal(queried, 0);
  assert.equal("context" in result, false);
});

test("项目名首尾空白被裁掉；只有空白时等同没有项目", async () => {
  const { logger } = captureLogger();

  const trimmed = await attachSessionProjectContext({
    envelope: sendTextEnvelope(),
    target: workspace,
    resolveSessionProjectName: async () => "  my app  ",
    logger,
  });
  const blank = await attachSessionProjectContext({
    envelope: sendTextEnvelope(),
    target: workspace,
    resolveSessionProjectName: async () => "   ",
    logger,
  });

  assert.deepEqual(trimmed.context, { projectName: "my app" });
  assert.equal("context" in blank, false);
});

test("超长项目名按码点截断到上限", async () => {
  const { logger } = captureLogger();

  const result = await attachSessionProjectContext({
    envelope: sendTextEnvelope(),
    target: workspace,
    resolveSessionProjectName: async () =>
      "项".repeat(COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH + 50),
    logger,
  });

  assert.equal(result.context?.projectName, "项".repeat(COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH));
});

test("查询失败：命令照常发送（不带 context），并记录带会话 ID 和原始错误的警告", async () => {
  const { logger, warnings } = captureLogger();

  const result = await attachSessionProjectContext({
    envelope: sendTextEnvelope({ context: { projectName: "伪造的项目" } }),
    target: workspace,
    resolveSessionProjectName: async () => {
      throw new Error("database is locked");
    },
    logger,
  });

  assert.equal("context" in result, false);
  assert.equal(result.type, "sendText");
  assert.equal(warnings.length, 1);
  const logged = warnings[0]!.map(String).join(" ");
  assert.match(logged, /session-existing/);
  assert.match(logged, /database is locked/);
});
