// Agent 异常退出诊断纯函数与跨层脱敏回归测试。
import assert from "node:assert/strict";
import * as dns from "node:dns";
import { readFileSync } from "node:fs";
import { constants as osConstants } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { getSystemErrorMap } from "node:util";
import {
  classifyAgentProcessExitCause,
  parseAgentProcessExitDiagnostic,
  redactAgentDiagnosticSecrets,
} from "@tcode/shared/agent-crash-diagnostic";

// 构造样本：长期运行的 Agent 在早期输出过 HTTP 429 响应对象，stderr 尾部仅剩逐行转储。
const STALE_HTTP_429_DUMP = [
  "    connection: 'keep-alive',",
  "    'content-type': 'application/json',",
  "    date: 'Mon, 02 Nov 2026 01:02:03 GMT',",
  "    eagleid: '0123456789abcdef0123456789',",
  "    server: 'ESA',",
  "    'set-cookie': ***REDACTED***,",
  "    'strict-transport-security': 'max-age=31536000; includeSubDomains',",
  "    'transfer-encoding': 'chunked',",
  "    vary: 'Origin, Access-Control-Request-Method',",
  "    via: 'cache-1.example[100,0,DP], cache-2.example[101,0]',",
  "    'x-content-type-options': 'nosniff',",
  "    'x-request-id': '20261102010203abcdef',",
  "    'x-site-cache-status': 'DYNAMIC'",
  "  },",
  "  responseStatus: 429,",
  "  statusCode: undefined,",
  "  code: undefined",
  "}",
];

const NATIVE_OOM_EXIT_CODE = 3758096392; // 0xE0000008

test("识别 Windows 原生内存分配失败退出码为 native_out_of_memory", () => {
  assert.equal(classifyAgentProcessExitCause(NATIVE_OOM_EXIT_CODE), "native_out_of_memory");
  // 有符号 int32 形式的同一个 DWORD。
  assert.equal(classifyAgentProcessExitCause(-536870904), "native_out_of_memory");
  for (const exitCode of [null, undefined, 0, 1, 137, 0xc0000005, 0x40010004]) {
    assert.equal(classifyAgentProcessExitCause(exitCode), undefined, String(exitCode));
  }
});

test("即使 stderr 结尾是旧 HTTP 429 转储也仍将 0xE0000008 诊断为 AgentOutOfMemory", () => {
  const diagnostic = parseAgentProcessExitDiagnostic({
    exitCode: NATIVE_OOM_EXIT_CODE,
    signal: null,
    stderrTail: STALE_HTTP_429_DUMP,
    workspacePath: "/Users/dev/project",
  });

  assert.equal(diagnostic.errorName, "AgentOutOfMemory");
  assert.equal(diagnostic.errorCode, "ERR_OUT_OF_MEMORY");
  assert.equal(diagnostic.diagnosticClass, "oom");
  assert.equal(diagnostic.errorMessage, "Native memory allocation failed (exit code 0xE0000008)");
  // stderr 仍随事件保留便于排查，但不得进入指纹导致同因不同日志分散。
  assert.match(diagnostic.errorStack, /responseStatus: 429/);
  const withoutStderr = parseAgentProcessExitDiagnostic({
    exitCode: NATIVE_OOM_EXIT_CODE,
    signal: null,
    workspacePath: "/Users/dev/other",
  });
  assert.equal(diagnostic.errorFingerprint, withoutStderr.errorFingerprint);
});

test("不从 HTTP 响应头转储中误提取错误码或摘要", () => {
  const exit1 = parseAgentProcessExitDiagnostic({
    exitCode: 1,
    signal: null,
    stderrTail: STALE_HTTP_429_DUMP,
    workspacePath: "/Users/dev/project",
  });

  assert.equal(exit1.errorCode, "");
  assert.equal(exit1.errorName, "AgentProcessExit");
  assert.equal(exit1.diagnosticClass, "none");
  assert.equal(exit1.errorMessage, "Agent process exited unexpectedly (code=1, signal=null)");

  const exit2 = parseAgentProcessExitDiagnostic({
    exitCode: 2,
    signal: null,
    stderrTail: STALE_HTTP_429_DUMP,
    workspacePath: "/Users/dev/project",
  });
  // 指纹随退出码区分，不能被同一段无关日志聚到一起。
  assert.notEqual(exit1.errorFingerprint, exit2.errorFingerprint);
});

test("未打印显式错误码时仅接受真实 errno 名称", () => {
  const diagnostic = parseAgentProcessExitDiagnostic({
    exitCode: 1,
    signal: null,
    stderrTail: ["Unexpected END of input while reading ENV file"],
    workspacePath: "/Users/dev/project",
  });
  assert.equal(diagnostic.errorCode, "");
  assert.equal(diagnostic.diagnosticClass, "generic");
});

test("保留 stderr 中的 errno 与 V8 堆内存溢出诊断", () => {
  const errno = parseAgentProcessExitDiagnostic({
    exitCode: 1,
    signal: null,
    stderrTail: [
      "node:events:497",
      "      throw er; // Unhandled 'error' event",
      "Error: write EPIPE",
      "    at afterWriteDispatched (node:internal/stream_base_commons:161:15)",
      "  errno: -32,",
      "  code: 'EPIPE',",
      "  syscall: 'write'",
      "}",
    ],
    workspacePath: "/Users/dev/project",
  });
  assert.equal(errno.errorName, "Error");
  assert.equal(errno.errorCode, "EPIPE");
  assert.equal(errno.diagnosticClass, "errno");
  assert.equal(errno.errorMessage, "write EPIPE");

  const heap = parseAgentProcessExitDiagnostic({
    exitCode: 134,
    signal: null,
    stderrTail: [
      "<--- Last few GCs --->",
      "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
    ],
    workspacePath: "/Users/dev/project",
  });
  assert.equal(heap.errorName, "AgentOutOfMemory");
  assert.equal(heap.errorCode, "ERR_OUT_OF_MEMORY");
  assert.equal(heap.diagnosticClass, "oom");
});

test("识别 Node 报告的所有 errno 与 DNS E* 错误名", () => {
  // 排除普通文本高频词 EOF 与 UNKNOWN，避免误报。
  const names = new Set([
    ...[...getSystemErrorMap().values()].map(([name]) => name),
    ...Object.keys(osConstants.errno),
    ...Object.values(dns).filter(
      (value): value is string => typeof value === "string" && /^E[A-Z]+$/.test(value),
    ),
  ]);
  names.delete("EOF");
  names.delete("UNKNOWN");
  // Windows 的 os.constants.errno 含 WSA* 常量，而 Node 报错使用 libuv 的 E* 名称。
  for (const name of names) if (!/^E[A-Z0-9_]+$/.test(name)) names.delete(name);
  for (const code of names) {
    const diagnostic = parseAgentProcessExitDiagnostic({
      exitCode: 1,
      signal: null,
      stderrTail: [`Error: getaddrinfo ${code} api.example.com`],
      workspacePath: "/Users/dev/project",
    });
    assert.equal(diagnostic.errorCode, code, code);
    assert.equal(diagnostic.diagnosticClass, "errno", code);
  }
});

test("不泄露 Bearer 令牌或 cookie 中的后续字段", () => {
  const diagnostic = parseAgentProcessExitDiagnostic({
    exitCode: 1,
    signal: null,
    stderrTail: [
      "Error: request failed",
      "  Authorization: Bearer fake-bearer-value-0001",
      "  cookie: session=fake-cookie-a; refresh=fake-cookie-b",
    ],
    workspacePath: "/Users/dev/project",
  });
  for (const secret of ["fake-bearer-value-0001", "fake-cookie-a", "fake-cookie-b"]) {
    assert.doesNotMatch(diagnostic.errorStack, new RegExp(secret), secret);
    assert.doesNotMatch(diagnostic.errorMessage, new RegExp(secret), secret);
  }
});

const SERVICES_SOURCE = resolve(
  import.meta.dirname,
  "../../services/src/tcode-agent/tcodeAgentProcessManager.ts",
);

function parseThroughServicesAndMain(stderrTail: string[]) {
  return parseAgentProcessExitDiagnostic({
    exitCode: 1,
    signal: null,
    stderrTail: stderrTail.map(redactAgentDiagnosticSecrets),
    workspacePath: "/Users/dev/project",
  });
}

test("services 层 stderr 脱敏必须委托给共享规则而非各自维护", () => {
  const source = readFileSync(SERVICES_SOURCE, "utf8");
  assert.match(source, /return redactAgentDiagnosticSecrets\(value\);/);
  assert.doesNotMatch(source, /Bearer\|Basic/);
});

test("经 services 层逐行脱敏后再解析仍不会泄露凭据", () => {
  const diagnostic = parseThroughServicesAndMain([
    "Error: request failed",
    "  Authorization: Bearer fake-bearer-value-0002",
    "  Proxy-Authorization: Basic fake-basic-value-0003",
    "  cookie: session=fake-cookie-d; refresh=fake-cookie-e",
  ]);
  for (const secret of [
    "fake-bearer-value-0002",
    "fake-basic-value-0003",
    "fake-cookie-d",
    "fake-cookie-e",
  ]) {
    assert.doesNotMatch(diagnostic.errorStack, new RegExp(secret), secret);
    assert.doesNotMatch(diagnostic.errorMessage, new RegExp(secret), secret);
  }
});

test("对已脱敏文本重复脱敏保持幂等", () => {
  for (const line of [
    "  Authorization: Bearer fake-bearer-value-0004",
    "  cookie: a=fake-cookie-f; b=fake-cookie-g",
    '{"headers":{"cookie":"sid=fake-cookie-h"},"code":"ECONNRESET"}',
    "  'set-cookie': [ 'sid=fake-cookie-i; Path=/' ],",
    "password=fake-password-0005 token: 'fake-token-0006'",
  ]) {
    const once = redactAgentDiagnosticSecrets(line);
    assert.equal(redactAgentDiagnosticSecrets(once), once, line);
  }
});

test("保留同一行带引号 cookie 之后的错误码", () => {
  const diagnostic = parseThroughServicesAndMain([
    '{"headers":{"cookie":"sid=fake-cookie-j; uid=fake-cookie-k"},"code":"ECONNRESET"}',
  ]);
  assert.doesNotMatch(diagnostic.errorStack, /fake-cookie-j|fake-cookie-k/);
  assert.equal(diagnostic.errorCode, "ECONNRESET");
  assert.equal(diagnostic.diagnosticClass, "errno");
});
