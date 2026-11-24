import assert from "node:assert/strict";
import test from "node:test";
import {
  REDACTED_PLACEHOLDER,
  isSensitiveKeyName,
  sanitizeSensitiveLogContent,
} from "./exportLogsRedaction.js";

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

test("模型 token 计数与预算字段不当作凭据", () => {
  for (const key of [
    "max_tokens",
    "max_completion_tokens",
    "max_output_tokens",
    "budget_tokens",
    "thinking_budget_tokens",
    "max_thinking_tokens",
    "cache_creation_input_tokens",
    "cache_read_input_tokens",
    "prompt_tokens_details",
    "completion_tokens_details",
    "prompt_tokens",
    "completion_tokens",
    "total_tokens",
    "input_tokens",
    "output_tokens",
    "reasoning_tokens",
    "cached_tokens",
    "token_count",
    "tokenizer",
    "public_key",
    "keywords",
    "author",
    "authority",
  ]) {
    assert.equal(isSensitiveKeyName(key), false, `${key} 不是凭据，应保留原值`);
  }
});

test("凭据类的令牌键仍然脱敏", () => {
  for (const key of [
    "tokens",
    "access_token",
    "access_tokens",
    "refresh_tokens",
    "session_tokens",
    "id_tokens",
    "api_tokens",
    "bearer_tokens",
    "csrf_token",
    "auth_input_tokens",
    "authorization",
    "password",
    "apiKey",
    "api_key",
    "client_secret",
    "secret_count",
  ]) {
    assert.equal(isSensitiveKeyName(key), true, `${key} 属于凭据，应脱敏`);
  }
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
    response: {
      usage: {
        prompt_tokens: 12,
        completion_tokens: 3,
        prompt_tokens_details: { cached_tokens: 0 },
        cache_creation_input_tokens: 0,
      },
    },
    connection: "postgres://admin:hunter2@db.internal:5432/app",
    api_key: null,
    secret_count: 3,
    session_token: true,
  });

  const output = sanitizeSensitiveLogContent(`${record}\n${record}\n`);
  const parsedLines = parseLines(output) as Array<Record<string, any>>;

  assert.equal(parsedLines.length, 2);
  for (const parsed of parsedLines) {
    const request = parsed.request;
    assert.equal(request.headers.Authorization, REDACTED_PLACEHOLDER);
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.equal(request.body.max_completion_tokens, 32000, "输出长度上限要保留原数值");
    assert.equal(request.body.stream, true);
    assert.equal(
      request.body.messages[0].content,
      `请求头 "Authorization: Bearer ${REDACTED_PLACEHOLDER}" 已发送`,
      "字符串里的令牌只替换令牌本身，引号保持转义",
    );

    const properties = request.body.tools[0].function.parameters.properties;
    assert.equal(properties.token, REDACTED_PLACEHOLDER, "对象值的敏感键整体替换为字符串");
    assert.equal(properties.password, REDACTED_PLACEHOLDER);
    assert.deepEqual(properties.user, { type: "string" });
    assert.deepEqual(request.body.tools[0].function.parameters.required, ["token"]);

    assert.deepEqual(parsed.response.usage, {
      prompt_tokens: 12,
      completion_tokens: 3,
      prompt_tokens_details: { cached_tokens: 0 },
      cache_creation_input_tokens: 0,
    });
    assert.equal(
      parsed.connection,
      `postgres://${REDACTED_PLACEHOLDER}:${REDACTED_PLACEHOLDER}@db.internal:5432/app`,
    );
    assert.equal(
      parsed.api_key,
      REDACTED_PLACEHOLDER,
      "null 值也替换，避免泄露“是否配置”之外的信息",
    );
    assert.equal(parsed.secret_count, REDACTED_PLACEHOLDER);
    assert.equal(parsed.session_token, REDACTED_PLACEHOLDER, "布尔值替换为字符串而不是裸占位符");
  }
});

test("顶层数组与特殊键名 __proto__ 脱敏后保持结构", () => {
  const arrayLine = '[{"token":"abc"},{"name":"x"}]';
  const protoLine = '{"__proto__":{"x":1},"password":"p"}';

  const [arrayParsed, protoParsed] = parseLines(
    sanitizeSensitiveLogContent(`${arrayLine}\n${protoLine}\n`),
  ) as [Array<Record<string, unknown>>, Record<string, unknown>];

  assert.deepEqual(arrayParsed, [{ token: REDACTED_PLACEHOLDER }, { name: "x" }]);
  assert.equal(Object.hasOwn(protoParsed, "__proto__"), true, "__proto__ 作为普通键保留");
  assert.deepEqual(Object.getOwnPropertyDescriptor(protoParsed, "__proto__")?.value, { x: 1 });
  assert.equal(protoParsed.password, REDACTED_PLACEHOLDER);
});

test("没有敏感内容的 JSON 行逐字节保持不变", () => {
  const clean = '{"id": 12345678901234567890,  "name":  "x", "nested": {"list": [1, 2.50, 3]}}';

  assert.equal(sanitizeSensitiveLogContent(`${clean}\n`), `${clean}\n`);
});

test("CRLF 行尾与前导空白在 JSON 行脱敏后保持不变", () => {
  const output = sanitizeSensitiveLogContent('  {"password":"p","n":1}\r\n{"ok":true}\r\n');

  const lines = output.split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "");
  assert.ok(lines[0]?.startsWith("  {"), "前导空白保留");
  assert.deepEqual(JSON.parse(lines[0] ?? ""), { password: REDACTED_PLACEHOLDER, n: 1 });
  assert.equal(lines[1], '{"ok":true}');
});

test("普通文本日志仍按键值模式脱敏，与 JSON 行混在同一块时互不影响", () => {
  const output = sanitizeSensitiveLogContent(
    [
      "OPENAI_API_KEY=sk-123",
      "Authorization: Bearer abcdef",
      'db_password = "pw"',
      "访问 https://host/path?token=abc&x=1 失败",
      '{"secret":"s","keep":"v"}',
      "max_completion_tokens=32000",
      "",
    ].join("\n"),
  );

  const lines = output.split("\n");
  assert.equal(lines[0], `OPENAI_API_KEY=${REDACTED_PLACEHOLDER}`);
  assert.equal(lines[1], `Authorization: Bearer ${REDACTED_PLACEHOLDER}`);
  assert.equal(lines[2], `db_password = "${REDACTED_PLACEHOLDER}"`);
  assert.equal(lines[3], `访问 https://host/path?token=${REDACTED_PLACEHOLDER}&x=1 失败`);
  assert.deepEqual(JSON.parse(lines[4] ?? ""), { secret: REDACTED_PLACEHOLDER, keep: "v" });
  assert.equal(lines[5], "max_completion_tokens=32000", "计数键在赋值风格里也保留");
});

test("多行 JSON 里的数字、布尔值脱敏后整体仍可解析", () => {
  const output = sanitizeSensitiveLogContent(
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
  assert.equal(parsed.pin_secret, REDACTED_PLACEHOLDER);
  assert.equal(parsed.flag_token, REDACTED_PLACEHOLDER);
  assert.equal(parsed.empty_password, REDACTED_PLACEHOLDER);
  assert.equal(parsed.name, "demo");
});

test("被截断而无法解析的 JSON 行仍按键值模式脱敏，不抛出异常", () => {
  const output = sanitizeSensitiveLogContent('{"token":"abc","msg":"被截断的内容\n');

  assert.match(output, /"token":"\*\*\*REDACTED\*\*\*"/);
  assert.doesNotMatch(output, /abc/);
});

test("新增遥测计数与构建快照字段不当作凭据，嵌套 JSON 字符串与凭据对象键也会被脱敏", () => {
  for (const key of [
    "prompt_cache_hit_tokens",
    "ephemeral_5m_input_tokens",
    "ephemeral_1h_input_tokens",
    "build_snapshot",
  ]) {
    assert.equal(isSensitiveKeyName(key), false, `${key} 应在允许清单内`);
  }

  const output = sanitizeSensitiveLogContent(
    JSON.stringify({
      usage: { prompt_cache_hit_tokens: 1200, ephemeral_5m_input_tokens: 400 },
      build_snapshot: "v0.0.22-main",
      payload: JSON.stringify({ refresh_token: "rt-nested-secret", keep: "ok" }),
      auth: { nested: "must-hide", other: "x" },
    }),
  );
  const parsed = JSON.parse(output) as Record<string, unknown>;
  assert.deepEqual(parsed.usage, {
    prompt_cache_hit_tokens: 1200,
    ephemeral_5m_input_tokens: 400,
  });
  assert.equal(parsed.build_snapshot, "v0.0.22-main");
  assert.equal(parsed.auth, REDACTED_PLACEHOLDER);
  assert.deepEqual(JSON.parse(String(parsed.payload)), {
    refresh_token: REDACTED_PLACEHOLDER,
    keep: "ok",
  });
});

test("超过深度上限的嵌套 JSON 会在受保护边界截断并保留合法 JSON 结构", () => {
  let deep: Record<string, unknown> = { secret: "sk-deep-value" };
  for (let i = 0; i < 270; i += 1) {
    deep = { child: deep };
  }
  const output = sanitizeSensitiveLogContent(JSON.stringify(deep));
  const parsed = JSON.parse(output) as unknown;
  assert.deepEqual(parsed, {
    exportRedaction: "line replaced: JSON nested deeper than 256 levels",
  });
});
