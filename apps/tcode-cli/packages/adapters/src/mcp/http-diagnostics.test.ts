import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SdkError, SdkErrorCode } from "@modelcontextprotocol/client";
import type { Logger } from "@tcode/contracts";
import type { McpServerFailureKind } from "@tcode/shared";
import { createSharedTCodeCredentialStore } from "../auth/shared-credentials.js";
import { describeMcpConnectionFailure, classifyMcpConnectionFailure } from "./http-diagnostics.js";
import { createMcpAdapter } from "./index.js";

interface LogRecord {
  message: string;
  context?: Record<string, unknown>;
}

function createRecordingLogger() {
  const warnings: LogRecord[] = [];
  const logger: Logger = {
    debug() {},
    info() {},
    warn(message, context) {
      warnings.push({ message, ...(context ? { context: { ...context } } : {}) });
    },
    error() {},
    child() {
      return logger;
    },
  };
  return { logger, warnings };
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function close(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

/** 取一个刚刚释放的本机端口，保证没有进程监听。 */
async function reserveClosedPortUrl(): Promise<string> {
  const server = createServer();
  const url = await listen(server);
  await close(server);
  return url;
}

/** 对任何请求都返回固定状态码的服务。 */
async function startStatusServer(status: number): Promise<{ url: string; stop(): Promise<void> }> {
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      response.statusCode = status;
      response.setHeader("content-type", "text/plain");
      response.end(`status ${status}`);
    });
  });
  const url = await listen(server);
  return { url, stop: () => close(server) };
}

function failedLogOf(warnings: LogRecord[], serverName: string): LogRecord | undefined {
  return warnings.find(
    (record) =>
      record.context?.event === "mcp.server.failed" && record.context?.mcpServerName === serverName,
  );
}

test("HTTP 连接被拒绝：归为网络不可达，错误文本与日志都带底层原因", async (t) => {
  const { logger, warnings } = createRecordingLogger();
  const adapter = createMcpAdapter({ env: process.env, logger });
  t.after(() => adapter.close());
  const url = await reserveClosedPortUrl();

  const status = await adapter.connectServer(
    "refused-http",
    { type: "http", url, timeoutMs: 10_000 },
    {},
  );

  assert.equal(status.status, "failed");
  assert.equal(status.failureKind, "network_unreachable");
  assert.match(status.error ?? "", /ECONNREFUSED/, "底层连接错误必须出现在界面详情里");
  assert.match(status.error ?? "", /Version negotiation probe failed/, "仍保留 SDK 原文便于对照");
  assert.match(
    String(failedLogOf(warnings, "refused-http")?.context?.error),
    /ECONNREFUSED/,
    "mcp.server.failed 日志的 error 字段也要带底层原因",
  );
});

// 401 用已配置的静态令牌触发：已带 Authorization 请求头的服务器不会走交互式 OAuth 授权，
// 令牌无效时直接按 401 分类，提示用户检查请求头里的令牌。
const HTTP_STATUS_CASES: Array<[number, McpServerFailureKind, Record<string, string>?]> = [
  [401, "authentication_required", { Authorization: "Bearer wrong-token" }],
  [403, "access_denied"],
  [404, "server_not_found"],
  [429, "rate_limited"],
  [500, "server_internal_error"],
  [502, "server_unavailable"],
  [503, "server_unavailable"],
  [400, "protocol_error"],
];

for (const [httpStatus, expectedKind, headers] of HTTP_STATUS_CASES) {
  test(`HTTP 服务返回 ${httpStatus}：归为 ${expectedKind}，不再提示协议协商失败`, async (t) => {
    const { logger, warnings } = createRecordingLogger();
    const adapter = createMcpAdapter({ env: process.env, logger });
    t.after(() => adapter.close());
    const server = await startStatusServer(httpStatus);
    t.after(() => server.stop());
    const name = `status-${httpStatus}`;

    const status = await adapter.connectServer(
      name,
      {
        type: "http",
        url: `${server.url}/mcp`,
        timeoutMs: 10_000,
        ...(headers ? { headers } : {}),
      },
      {},
    );

    assert.equal(status.status, "failed");
    assert.equal(status.failureKind, expectedKind);
    assert.match(status.error ?? "", new RegExp(String(httpStatus)), "详情里要能看到状态码");
    assert.match(
      String(failedLogOf(warnings, name)?.context?.error),
      new RegExp(String(httpStatus)),
    );
  });
}

test("需要静态令牌的服务返回 401 且没有任何 OAuth 入口：归为 authentication_required，提示指向请求头", async (t) => {
  // 凭据库放进临时目录，不触碰真实的用户凭据文件。
  const dir = await mkdtemp(join(tmpdir(), "tcode-mcp-static-token-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const credentialStore = createSharedTCodeCredentialStore({
    filePath: join(dir, "credentials.json"),
    env: { TCODE_CREDENTIAL_SECRET: "static-token-test-secret" },
  });
  const requested: string[] = [];
  const server = createServer((request, response) => {
    requested.push(`${request.method} ${request.url}`);
    request.resume();
    request.on("end", () => {
      const isMcpEndpoint = request.url === "/mcp";
      response.statusCode = isMcpEndpoint ? 401 : 404;
      response.setHeader("content-type", "text/plain");
      response.end(isMcpEndpoint ? "token required" : "not found");
    });
  });
  const url = await listen(server);
  t.after(() => close(server));
  const { logger } = createRecordingLogger();
  const adapter = createMcpAdapter({ env: process.env, logger, mcpOAuth: { credentialStore } });
  t.after(() => adapter.close());

  const status = await adapter.connectServer(
    "static-token-http",
    { type: "http", url: `${url}/mcp`, timeoutMs: 10_000 },
    {},
  );

  assert.equal(status.status, "failed");
  assert.equal(
    status.failureKind,
    "authentication_required",
    "服务器没有 OAuth 入口时，提示应指向请求头里的令牌，而不是“重新授权”",
  );
  assert.match(status.error ?? "", /Authorization header/);
  assert.ok(
    requested.some((entry) => entry.includes("/.well-known/")),
    "必须先做过 OAuth discovery，才能确认服务器没有授权入口",
  );
});
test("SSE 连接被拒绝：归为网络不可达并带底层原因；返回 404 归为 server_not_found", async (t) => {
  const adapter = createMcpAdapter({ env: process.env });
  t.after(() => adapter.close());
  const refusedUrl = await reserveClosedPortUrl();
  const server = await startStatusServer(404);
  t.after(() => server.stop());

  const refused = await adapter.connectServer(
    "refused-sse",
    { type: "sse", url: `${refusedUrl}/sse`, timeoutMs: 10_000 },
    {},
  );
  const notFound = await adapter.connectServer(
    "missing-sse",
    { type: "sse", url: `${server.url}/sse`, timeoutMs: 10_000 },
    {},
  );

  assert.equal(refused.failureKind, "network_unreachable");
  assert.match(refused.error ?? "", /ECONNREFUSED/);
  assert.equal(notFound.failureKind, "server_not_found");
  assert.match(notFound.error ?? "", /404/);
});

test("已连上但列工具时服务返回 500：仍是 tool_list_failed，不被状态码分类覆盖", async (t) => {
  const adapter = createMcpAdapter({ env: process.env });
  t.after(() => adapter.close());
  // 旧协议握手：initialize 正常应答，通知返回 202，tools/list 返回 500。
  const server = createServer((request, response) => {
    if (request.method !== "POST") {
      response.statusCode = 405;
      response.end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const message = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        id?: number;
        method: string;
        params?: { protocolVersion?: string };
      };
      if (message.method === "initialize") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            result: {
              protocolVersion: message.params?.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "list-fails-fixture", version: "1.0.0" },
            },
          }),
        );
        return;
      }
      response.statusCode = message.method === "tools/list" ? 500 : 202;
      response.end();
    });
  });
  const url = await listen(server);
  t.after(() => close(server));

  const status = await adapter.connectServer(
    "list-fails",
    { type: "http", url: `${url}/mcp`, protocolVersion: "legacy", timeoutMs: 10_000 },
    {},
  );

  assert.equal(status.status, "failed");
  assert.equal(status.failureKind, "tool_list_failed");
});

test("服务器对探测回出无法解析的 JSON-RPC 错误（HTTP 200、id 为 null）：仍归为协议协商失败", async (t) => {
  const adapter = createMcpAdapter({ env: process.env });
  t.after(() => adapter.close());
  // 某些非标准服务器对未知方法回 200 加 id 为 null 的错误体，响应过不了 SDK 的消息校验，
  // 底层不是网络错误，不能被误归为网络不可达。
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "no" } }),
      );
    });
  });
  const url = await listen(server);
  t.after(() => close(server));

  const status = await adapter.connectServer(
    "nonstandard-probe",
    { type: "http", url: `${url}/mcp`, timeoutMs: 10_000 },
    {},
  );

  assert.equal(status.status, "failed");
  assert.equal(status.failureKind, "protocol_negotiation_failed");
});

test("协商失败没有底层 cause 与状态码时仍归为协议协商失败", () => {
  const error = new SdkError(
    SdkErrorCode.EraNegotiationFailed,
    "Version negotiation failed: the server did not offer pinned protocol version 2026-07-28 via server/discover (no fallback in pin mode)",
  );

  assert.equal(classifyMcpConnectionFailure(error, "http"), "protocol_negotiation_failed");
  assert.equal(classifyMcpConnectionFailure(error, "stdio"), "protocol_negotiation_failed");
});

test("协商失败的底层不是系统级网络错误（响应校验失败）时，不归为网络不可达", () => {
  const validationCause = new SyntaxError("Unexpected token < in JSON");
  const error = new SdkError(
    SdkErrorCode.EraNegotiationFailed,
    "Version negotiation probe failed: Unexpected token < in JSON",
    { cause: validationCause },
  );

  assert.equal(classifyMcpConnectionFailure(error, "http"), "protocol_negotiation_failed");
});

test("协商失败带底层网络错误时，HTTP 归为网络不可达，stdio 保持原有判断", () => {
  const networkCause = new TypeError("fetch failed", {
    cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), { code: "ECONNREFUSED" }),
  });
  const error = new SdkError(
    SdkErrorCode.EraNegotiationFailed,
    "Version negotiation probe failed: fetch failed",
    { cause: networkCause },
  );

  assert.equal(classifyMcpConnectionFailure(error, "http"), "network_unreachable");
  assert.equal(classifyMcpConnectionFailure(error, "stdio"), "protocol_negotiation_failed");
});

test("没有结构化依据的错误不分类，交给连接阶段的默认分类", () => {
  assert.equal(classifyMcpConnectionFailure(new Error("something odd"), "http"), undefined);
  assert.equal(classifyMcpConnectionFailure("plain string", "sse"), undefined);
});

test("错误文本：HTTP 追加底层原因、不重复已有内容、循环 cause 不死循环，stdio 原文不变", () => {
  const root = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9"), {
    code: "ECONNREFUSED",
  });
  const fetchFailed = new TypeError("fetch failed", { cause: root });
  const wrapped = new SdkError(
    SdkErrorCode.EraNegotiationFailed,
    "Version negotiation probe failed: fetch failed",
    { cause: fetchFailed },
  );

  assert.equal(
    describeMcpConnectionFailure(wrapped, "http"),
    "Version negotiation probe failed: fetch failed（底层原因：connect ECONNREFUSED 127.0.0.1:9）",
  );
  assert.equal(
    describeMcpConnectionFailure(wrapped, "stdio"),
    "Version negotiation probe failed: fetch failed",
  );
  assert.equal(describeMcpConnectionFailure("plain", "http"), "plain");

  const loop = new Error("loop") as Error & { cause?: unknown };
  loop.cause = loop;
  assert.equal(describeMcpConnectionFailure(loop, "http"), "loop");
});
