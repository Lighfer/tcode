import assert from "node:assert/strict";
import test from "node:test";
import {
  LOG_REDACTED_PLACEHOLDER,
  redactDiagnosticLogText,
  sanitizeSensitiveLogChunk,
  scanPrivateKeyBlockOpenState,
} from "./logRedaction.js";

function parseLines(content: string): unknown[] {
  return content
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line, index) => {
      try {
        return JSON.parse(line) as unknown;
      } catch (error) {
        throw new Error(
          `第 ${index + 1} 行脱敏后不是合法 JSON：${error instanceof Error ? error.message : String(error)}；内容：${line.slice(0, 200)}`,
        );
      }
    });
}

test("模型 token 计数与预算字段不当作凭据，凭据键及敏感数字仍然脱敏", () => {
  const record = JSON.stringify({
    max_completion_tokens: 32000,
    prompt_tokens: 12,
    prompt_tokens_details: { cached_tokens: 0 },
    cache_creation_input_tokens: 0,
    prompt_cache_hit_tokens: 1200,
    ephemeral_5m_input_tokens: 400,
    build_snapshot: "v0.0.22-main",
    tokenizer: "tiktoken",
    public_key: "pub",
    author: "tester",
    access_token: "access-secret",
    refreshTokens: "refresh-secret",
    password: "pw",
    secret_count: 3,
    session_token: true,
    api_key: null,
  });

  const parsed = JSON.parse(sanitizeSensitiveLogChunk(record)) as Record<string, unknown>;

  assert.equal(parsed.max_completion_tokens, 32000);
  assert.equal(parsed.prompt_tokens, 12);
  assert.deepEqual(parsed.prompt_tokens_details, { cached_tokens: 0 });
  assert.equal(parsed.cache_creation_input_tokens, 0);
  assert.equal(parsed.prompt_cache_hit_tokens, 1200);
  assert.equal(parsed.ephemeral_5m_input_tokens, 400);
  assert.equal(parsed.build_snapshot, "v0.0.22-main");
  assert.equal(parsed.tokenizer, "tiktoken");
  assert.equal(parsed.public_key, "pub");
  assert.equal(parsed.author, "tester");
  assert.equal(parsed.access_token, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.refreshTokens, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.password, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.secret_count, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.session_token, true);
  assert.equal(parsed.api_key, null);
});

test("整行 JSON 的模型请求记录脱敏后逐行仍是合法 JSON", () => {
  const record = JSON.stringify({
    request: {
      url: "https://gateway.internal/v1/chat/completions",
      headers: { Authorization: "Bearer sk-secret-123456", "Content-Type": "application/json" },
      body: {
        model: "qwen",
        max_completion_tokens: 32000,
        stream: true,
        messages: [{ role: "user", content: '请求头 "Authorization: Bearer abc123token" 已发送' }],
        tools: [
          {
            type: "function",
            function: {
              name: "login",
              parameters: {
                type: "object",
                properties: {
                  token: { type: "string", description: "access token" },
                  password: { type: "string" },
                  user: { type: "string" },
                },
                required: ["token"],
              },
            },
          },
        ],
      },
    },
    response: { usage: { prompt_tokens: 12, completion_tokens: 3 } },
    connection: "postgres://admin:hunter2@db.internal:5432/app",
    api_key: null,
    secret_count: 3,
    session_token: true,
  });

  const output = sanitizeSensitiveLogChunk(`${record}\n${record}\n`);
  const parsedLines = parseLines(output) as Array<Record<string, any>>;

  assert.equal(parsedLines.length, 2);
  for (const parsed of parsedLines) {
    assert.equal(parsed.request.headers.Authorization, LOG_REDACTED_PLACEHOLDER);
    assert.equal(parsed.request.headers["Content-Type"], "application/json");
    assert.equal(parsed.request.body.max_completion_tokens, 32000);
    assert.equal(parsed.request.body.stream, true);
    assert.equal(
      parsed.request.body.messages[0].content,
      `请求头 "Authorization: Bearer ${LOG_REDACTED_PLACEHOLDER}" 已发送`,
    );
    const tokenProperty = parsed.request.body.tools[0].function.parameters.properties
      .token as Record<string, unknown>;
    assert.deepEqual(Object.values(tokenProperty), [
      LOG_REDACTED_PLACEHOLDER,
      LOG_REDACTED_PLACEHOLDER,
    ]);
    assert.equal(JSON.stringify(tokenProperty).includes("access token"), false);
    assert.deepEqual(parsed.request.body.tools[0].function.parameters.properties.user, {
      type: "string",
    });
    assert.deepEqual(parsed.response.usage, { prompt_tokens: 12, completion_tokens: 3 });
    assert.equal(
      parsed.connection,
      `postgres://${LOG_REDACTED_PLACEHOLDER}:${LOG_REDACTED_PLACEHOLDER}@db.internal:5432/app`,
    );
    assert.equal(parsed.api_key, null);
    assert.equal(parsed.secret_count, LOG_REDACTED_PLACEHOLDER);
    assert.equal(parsed.session_token, true);
  }
});

test("顶层数组、特殊键名 __proto__ 与嵌套敏感对象脱敏后保持结构", () => {
  const arrayLine = '[{"token":"abc"},{"name":"x"}]';
  const protoLine =
    '{"__proto__":{"x":1},"password":"p","auth":{"nested":"must-hide","flag":true}}';

  const [arrayParsed, protoParsed] = parseLines(
    sanitizeSensitiveLogChunk(`${arrayLine}\n${protoLine}\n`),
  ) as [Array<Record<string, unknown>>, Record<string, any>];

  assert.deepEqual(arrayParsed, [{ token: LOG_REDACTED_PLACEHOLDER }, { name: "x" }]);
  assert.equal(Object.hasOwn(protoParsed, "__proto__"), true);
  assert.deepEqual(Object.getOwnPropertyDescriptor(protoParsed, "__proto__")?.value, { x: 1 });
  assert.equal(protoParsed.password, LOG_REDACTED_PLACEHOLDER);
  assert.equal(Object.values(protoParsed.auth as Record<string, unknown>).includes(true), true);
  assert.equal(JSON.stringify(protoParsed.auth).includes("must-hide"), false);
});

test("没有敏感内容的 JSON 行逐字节保持不变，CRLF 与前导空白保留", () => {
  const clean = '{"id": 12345678901234567890,  "name":  "x", "nested": {"list": [1, 2.50, 3]}}';
  assert.equal(sanitizeSensitiveLogChunk(`${clean}\n`), `${clean}\n`);

  const output = sanitizeSensitiveLogChunk('  {"password":"p","n":1}\r\n{"ok":true}\r\n');
  const lines = output.split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(JSON.parse(lines[0] ?? "").password, LOG_REDACTED_PLACEHOLDER);
  assert.ok(lines[0]?.startsWith("  {"));
  assert.equal(lines[1], '{"ok":true}');
});

test("普通文本日志按键值、Bearer、查询参数与连接串脱敏", () => {
  const output = sanitizeSensitiveLogChunk(
    [
      "OPENAI_API_KEY=sk-123",
      "Authorization: Bearer abcdef",
      'db_password = "pw"',
      "访问 https://host/path?token=abc&x=1 失败",
      "postgres://user:pass@db.local/app",
      '{"secret":"s","keep":"v"}',
      "max_completion_tokens=32000",
      "[2026-12-01 19:38:37.000] [info] login password=hunter2 ok",
      '[2026-12-01 19:38:37.000] [info] retry api_key="sk-live-123" status=1',
      "[2026-12-01 19:38:37.000] [info] max_completion_tokens=32000 kept",
      '{"a":"password=","b":1}',
      "",
    ].join("\n"),
  );

  const lines = output.split("\n");
  assert.equal(lines[0], `OPENAI_API_KEY=${LOG_REDACTED_PLACEHOLDER}`);
  assert.equal(lines[1], `Authorization: Bearer ${LOG_REDACTED_PLACEHOLDER}`);
  assert.equal(lines[2], `db_password = "${LOG_REDACTED_PLACEHOLDER}"`);
  assert.equal(lines[3], `访问 https://host/path?token=${LOG_REDACTED_PLACEHOLDER}&x=1 失败`);
  assert.equal(
    lines[4],
    `postgres://${LOG_REDACTED_PLACEHOLDER}:${LOG_REDACTED_PLACEHOLDER}@db.local/app`,
  );
  assert.deepEqual(JSON.parse(lines[5] ?? ""), { secret: LOG_REDACTED_PLACEHOLDER, keep: "v" });
  assert.equal(lines[6], "max_completion_tokens=32000");
  assert.equal(
    lines[7],
    `[2026-12-01 19:38:37.000] [info] login password=${LOG_REDACTED_PLACEHOLDER} ok`,
  );
  assert.equal(
    lines[8],
    `[2026-12-01 19:38:37.000] [info] retry api_key="${LOG_REDACTED_PLACEHOLDER}" status=1`,
  );
  assert.equal(lines[9], "[2026-12-01 19:38:37.000] [info] max_completion_tokens=32000 kept");
  assert.deepEqual(JSON.parse(lines[10] ?? ""), { a: "password=", b: 1 });
});

test("多行 JSON 与截断 JSON 按键名脱敏，超过深度上限的行替换为合法 JSON", () => {
  const output = sanitizeSensitiveLogChunk(
    [
      "{",
      '  "max_completion_tokens": 32000,',
      '  "pin_secret": 1234,',
      '  "flag_token": true,',
      '  "empty_password": null,',
      '  "name": "demo"',
      "}",
      "",
    ].join("\n"),
  );
  const parsed = JSON.parse(output) as Record<string, unknown>;
  assert.equal(parsed.max_completion_tokens, 32000);
  assert.equal(parsed.pin_secret, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.flag_token, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.empty_password, LOG_REDACTED_PLACEHOLDER);
  assert.equal(parsed.name, "demo");

  const truncated = sanitizeSensitiveLogChunk('{"token":"abc","msg":"被截断的内容\n');
  assert.match(truncated, /"token":"\*\*\*REDACTED\*\*\*"/);
  assert.doesNotMatch(truncated, /abc/);

  let deep: Record<string, unknown> = { secret: "sk-deep-value" };
  for (let index = 0; index < 270; index += 1) {
    deep = { child: deep };
  }
  const deepOutput = sanitizeSensitiveLogChunk(JSON.stringify(deep));
  assert.deepEqual(JSON.parse(deepOutput), {
    exportRedaction: "line replaced: JSON nested deeper than 256 levels",
  });
});

test("私钥块在分行前整体脱敏；缺少 END 时只删到本行末尾，不吞后面的日志行", () => {
  const completeBlock = [
    "before",
    "-----BEGIN RSA PRIVATE KEY-----",
    "MIIEowIBAAKCAQEAfake",
    "-----END RSA PRIVATE KEY-----",
    "after",
    "",
  ].join("\n");
  const redactedBlock = sanitizeSensitiveLogChunk(completeBlock);
  assert.match(redactedBlock, /\*\*\*REDACTED\*\*\*/);
  assert.doesNotMatch(
    redactedBlock,
    /BEGIN RSA PRIVATE KEY|MIIEowIBAAKCAQEAfake|END RSA PRIVATE KEY/,
  );
  assert.match(redactedBlock, /before/);
  assert.match(redactedBlock, /after/);

  const unclosed = [
    "-----BEGIN RSA PRIVATE KEY----- FAKE_SECRET truncated",
    "[2026-12-01 19:38:37.000] [info] next line kept",
    "",
  ].join("\n");
  const redactedUnclosed = sanitizeSensitiveLogChunk(unclosed);
  assert.match(redactedUnclosed, /\*\*\*REDACTED\*\*\*/);
  assert.doesNotMatch(redactedUnclosed, /-----BEGIN RSA PRIVATE KEY-----/);
  assert.match(redactedUnclosed, /next line kept/);
});

test("scanPrivateKeyBlockOpenState 逐行推进跨行私钥块的开闭状态", () => {
  const begin = "-----BEGIN PRIVATE KEY-----";
  const end = "-----END PRIVATE KEY-----";
  assert.equal(scanPrivateKeyBlockOpenState("before\n", false), false);
  assert.equal(scanPrivateKeyBlockOpenState(`${begin}\n`, false), true);
  assert.equal(scanPrivateKeyBlockOpenState("MIIEfake\n", true), true);
  assert.equal(scanPrivateKeyBlockOpenState(`${end}\nafter\n`, true), false);
  assert.equal(scanPrivateKeyBlockOpenState(`${end}\n${begin}\n`, true), true);
  assert.equal(
    scanPrivateKeyBlockOpenState(`${begin}\nfirst\n${end}\n${begin}\nsecond\n`, false),
    true,
  );
  assert.equal(
    scanPrivateKeyBlockOpenState(
      `${begin}\nfirst\n${end}\n${begin}\nsecond\n${end}\nafter\n`,
      false,
    ),
    false,
  );
});

test("上传包脱敏入口保留日志行与 URL 路径，并删除行内赋值和用户目录", () => {
  const text = [
    JSON.stringify({
      message: "GET https://api.example.com/v1/chat?access_token=abc",
      token: "secret-token",
    }),
    "[2026-12-01 19:38:37.000] [info] login password=hunter2 ok",
    "file /home/alice/project/config.json opened",
    "-----BEGIN RSA PRIVATE KEY----- FAKE_SECRET truncated",
    "[2026-12-01 19:38:37.000] [info] next line kept",
  ].join("\n");

  const output = redactDiagnosticLogText(text);
  const lines = output.split("\n");
  const first = JSON.parse(lines[0] ?? "") as Record<string, string>;
  assert.equal(
    first.message,
    `GET https://api.example.com/v1/chat?access_token=${LOG_REDACTED_PLACEHOLDER}`,
  );
  assert.equal(first.token, LOG_REDACTED_PLACEHOLDER);
  assert.match(lines[1] ?? "", /login password=\*\*\*REDACTED\*\*\* ok/);
  assert.match(lines[2] ?? "", /file \[USER_PATH\] opened/);
  assert.doesNotMatch(lines[3] ?? "", /BEGIN RSA PRIVATE KEY/);
  assert.match(lines[4] ?? "", /next line kept/);
});
