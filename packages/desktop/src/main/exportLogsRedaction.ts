/**
 * 导出日志的脱敏规则。
 *
 * 纯函数集合，不依赖 Electron；规则说明见 export-logs.spec.md。
 * `exportLogs.ts` 在流式复制每个文本日志时逐块调用 `sanitizeSensitiveLogContent`。
 */

export const REDACTED_PLACEHOLDER = "***REDACTED***";
const SENSITIVE_KEY_SUBSTRING_PATTERN = [
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "credential",
  "api(?:_|-)?key",
  "access(?:_|-)?key",
  "private(?:_|-)?key",
  "auth",
  "cookie",
  "dsn",
  "conn(?:ection)?(?:_|-)?str(?:ing)?",
  "database(?:_|-)?url",
  "db(?:_|-)?url",
].join("|");
const SENSITIVE_KEY_NAME_REGEX = new RegExp(`(?:${SENSITIVE_KEY_SUBSTRING_PATTERN})`, "i");

// 覆盖常见 provider 用量键（含 camelCase、ephemeral_*_input、prompt_cache_hit/miss、max_output/completion 等）
// 与内部结构键 build_snapshot（避免命中 "dsn" 子串），同时严格排除 access/session/refresh/auth 等凭据键。
const TOKEN_COUNT_QUALIFIER_PATTERN = [
  "prompt",
  "completion",
  "total",
  "input",
  "output",
  "cached?",
  "creation",
  "read",
  "write",
  "reasoning",
  "max",
  "budget",
  "thinking",
  "audio",
  "text",
  "image",
  "candidates",
  "thoughts",
  "accepted_prediction",
  "rejected_prediction",
  "tool_use",
  "tool_use_prompt",
  "max_output",
  "max_completion",
  "prompt_cache_(?:hit|miss)",
  "(?:un)?cached(?:_(?:read|write|content))?(?:_input)?",
  "cache_(?:read|write|creation)(?:_input)?",
  "ephemeral_\\d+[mh]_input",
].join("|");

const NON_SENSITIVE_KEY_NAME_ALLOWLIST_REGEX = new RegExp(
  [
    "^(?:public_key|keywords?|tokenizer|token_count|build_snapshot|author(?:s|ity|ed)?",
    `|(?:total_)?(?:(?:${TOKEN_COUNT_QUALIFIER_PATTERN})_)+tokens(?:_details)?`,
    `|(?:total_)?(?:${TOKEN_COUNT_QUALIFIER_PATTERN})_(?:tokens(?:_details)?|token_count))$`,
  ]
    .join("")
    .replaceAll("_", "(?:_|-)?"),
  "i",
);

export function isSensitiveKeyName(keyName: string): boolean {
  if (NON_SENSITIVE_KEY_NAME_ALLOWLIST_REGEX.test(keyName)) {
    return false;
  }
  return SENSITIVE_KEY_NAME_REGEX.test(keyName);
}

const JSON_STYLE_SENSITIVE_VALUE_REGEX =
  /(["'])([A-Za-z0-9_.-]+)\1(\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[[{]|[^,\r\n}\]]+)/g;
const ASSIGNMENT_STYLE_SENSITIVE_VALUE_REGEX =
  /((?:^|\n)[ \t]*)([A-Za-z0-9_.-]+)([ \t]*=[ \t]*)([^\r\n#]+)/g;
const HEADER_STYLE_SENSITIVE_VALUE_REGEX =
  /((?:^|\n)[ \t]*)([A-Za-z0-9-]+)([ \t]*:[ \t]*)([^\r\n]+)/g;
const BEARER_TOKEN_REGEX = /(Bearer\s+)([^\s"']+)/g;
const QUERY_TOKEN_REGEX =
  /([?&](?:key|api(?:_|-)?key|access(?:_|-)?token|refresh(?:_|-)?token|token|password|passwd|pwd|secret|client(?:_|-)?secret|auth(?:_|-)?token|session(?:_|-)?token)=)([^&#\s]+)/gi;
const CONNECTION_STRING_CREDENTIALS_REGEX =
  /\b([a-z][a-z0-9+.-]*:\/\/)([^:/\s]*):([^/\s]+)@(?=[^@/\s])/gi;

const JSON_BARE_LITERAL_REGEX = /^(?:-?\d[\d.eE+-]*|true|false|null)$/;
const MAX_JSON_REDACTION_DEPTH = 256;
const JSON_DEPTH_EXCEEDED = Symbol("json-redaction-depth-exceeded");
const JSON_DEPTH_EXCEEDED_LINE = JSON.stringify({
  exportRedaction: `line replaced: JSON nested deeper than ${MAX_JSON_REDACTION_DEPTH} levels`,
});

const RAW_JSON = JSON as unknown as {
  rawJSON?: (text: string) => unknown;
  isRawJSON?: (value: unknown) => boolean;
};

function isRawJsonNumber(value: unknown): boolean {
  return RAW_JSON.isRawJSON?.(value) === true;
}

function parseJsonPreservingNumbers(text: string): unknown {
  const rawJSON = RAW_JSON.rawJSON;
  if (!rawJSON) return JSON.parse(text) as unknown;
  return JSON.parse(text, (_key, value: unknown, context?: { source?: string }) =>
    typeof value === "number" && context?.source !== undefined && String(value) !== context.source
      ? rawJSON(context.source)
      : value,
  ) as unknown;
}

function redactValue(rawValue: string, jsonKeyQuote = ""): string {
  const leadingSpaces = rawValue.match(/^\s*/)?.[0] ?? "";
  const trailingSpaces = rawValue.match(/\s*$/)?.[0] ?? "";
  const core = rawValue.trim();
  const valueQuote =
    core.startsWith('"') && core.endsWith('"')
      ? '"'
      : core.startsWith("'") && core.endsWith("'")
        ? "'"
        : "";
  const quote =
    valueQuote || (jsonKeyQuote && JSON_BARE_LITERAL_REGEX.test(core) ? jsonKeyQuote : "");
  const redacted = quote ? `${quote}${REDACTED_PLACEHOLDER}${quote}` : REDACTED_PLACEHOLDER;
  return `${leadingSpaces}${redacted}${trailingSpaces}`;
}

function redactHeaderValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (/^bearer\s+/i.test(trimmed)) {
    return trimmed.replace(/^bearer\s+.+$/i, `Bearer ${REDACTED_PLACEHOLDER}`);
  }
  return REDACTED_PLACEHOLDER;
}

function redactConnectionStringCredentials(rawContent: string): string {
  return rawContent.replace(
    CONNECTION_STRING_CREDENTIALS_REGEX,
    (_match, scheme: string) => `${scheme}${REDACTED_PLACEHOLDER}:${REDACTED_PLACEHOLDER}@`,
  );
}

/** 按“值形态”脱敏单个字符串：连接串凭据、Bearer 令牌与 URL 查询凭据。 */
function redactValueShapes(text: string): string {
  return redactConnectionStringCredentials(text)
    .replace(BEARER_TOKEN_REGEX, `$1${REDACTED_PLACEHOLDER}`)
    .replace(QUERY_TOKEN_REGEX, `$1${REDACTED_PLACEHOLDER}`);
}

function findBracketedValueEnd(content: string, start: number): number {
  let depth = 0;
  let stringQuote = "";
  for (let index = start; index < content.length; index += 1) {
    const char = content[index];
    if (char === "\n" || char === "\r") return -1;
    if (stringQuote) {
      if (char === "\\") index += 1;
      else if (char === stringQuote) stringQuote = "";
      continue;
    }
    if (char === '"' || char === "'") stringQuote = char;
    else if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

function redactJsonStyleValues(content: string): string {
  const pattern = JSON_STYLE_SENSITIVE_VALUE_REGEX;
  pattern.lastIndex = 0;
  let output = "";
  let cursor = 0;
  for (let match = pattern.exec(content); match; match = pattern.exec(content)) {
    const [whole, quote = '"', keyName = "", , rawValue = ""] = match;
    if (!isSensitiveKeyName(keyName)) continue;
    const valueStart = match.index + whole.length - rawValue.length;
    let valueEnd = valueStart + rawValue.length;
    let replacement: string;
    if (rawValue === "{" || rawValue === "[") {
      const bracketEnd = findBracketedValueEnd(content, valueStart);
      if (bracketEnd === -1) {
        const lineBreak = content.slice(valueStart).search(/[\r\n]/);
        const lineEnd = lineBreak === -1 ? content.length : valueStart + lineBreak;
        if (content.slice(valueStart + 1, lineEnd).trim() === "") continue;
        valueEnd = lineEnd;
      } else {
        valueEnd = bracketEnd;
      }
      replacement = `${quote}${REDACTED_PLACEHOLDER}${quote}`;
    } else {
      replacement = redactValue(rawValue, quote);
    }
    output += content.slice(cursor, valueStart) + replacement;
    cursor = valueEnd;
    pattern.lastIndex = valueEnd;
  }
  pattern.lastIndex = 0;
  return output + content.slice(cursor);
}

function redactJsonObjectKey(
  key: string,
  source: object,
  result: Record<string, unknown>,
  nextSuffix: Map<string, number>,
  state: { changed: boolean },
): string {
  if (!/[^\w.$-]/.test(key)) return key;
  const sanitized = redactValueShapes(key);
  if (sanitized === key) return key;
  state.changed = true;
  let index = nextSuffix.get(sanitized) ?? 1;
  let candidate = index === 1 ? sanitized : `${sanitized} (${index})`;
  while (Object.hasOwn(result, candidate) || Object.hasOwn(source, candidate)) {
    index += 1;
    candidate = `${sanitized} (${index})`;
  }
  nextSuffix.set(sanitized, index + 1);
  return candidate;
}

function redactJsonStringValue(value: string, state: { changed: boolean }, depth: number): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const nested = redactJsonText(trimmed, depth + 1);
    if (nested.kind === "unchanged") return value;
    if (nested.kind === "changed") {
      state.changed = true;
      return nested.text;
    }
  }
  const redacted = redactValueShapes(value);
  if (redacted !== value) state.changed = true;
  return redacted;
}

function redactJsonValue(value: unknown, state: { changed: boolean }, depth = 0): unknown {
  if (depth > MAX_JSON_REDACTION_DEPTH) throw JSON_DEPTH_EXCEEDED;
  if (typeof value === "string") {
    return redactJsonStringValue(value, state, depth);
  }
  if (typeof value === "number" || isRawJsonNumber(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item, state, depth + 1));
  }
  if (value !== null && typeof value === "object") {
    // 使用无原型对象重建，避免 `__proto__` 触发原型 setter 而丢失字段。
    const result = Object.create(null) as Record<string, unknown>;
    const nextSuffix = new Map<string, number>();
    for (const [key, child] of Object.entries(value)) {
      const outputKey = redactJsonObjectKey(key, value, result, nextSuffix, state);
      if (isSensitiveKeyName(key)) {
        // 敏感键下的标量（含 null/boolean/数字）及对象整体换成占位符，避免泄露额外配置状态。
        state.changed = true;
        result[outputKey] = REDACTED_PLACEHOLDER;
      } else {
        result[outputKey] = redactJsonValue(child, state, depth + 1);
      }
    }
    return result;
  }
  return value;
}

function redactJsonText(
  text: string,
  depth: number,
): { kind: "invalid" } | { kind: "unchanged" } | { kind: "changed"; text: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { kind: "invalid" };
  }
  const probe = { changed: false };
  redactJsonValue(parsed, probe, depth);
  if (!probe.changed) return { kind: "unchanged" };
  const state = { changed: false };
  const redacted = redactJsonValue(parseJsonPreservingNumbers(text), state, depth);
  return { kind: "changed", text: JSON.stringify(redacted) };
}

/**
 * 整行是 JSON 对象、数组或字符串时按结构脱敏，保证脱敏后仍是合法 JSON。
 * 非 JSON 或被截断的行返回 `undefined`，交由文本模式兜底；嵌套超深的行整行替换。
 */
function sanitizeJsonLine(line: string): string | undefined {
  const body = line.trim();
  const opening = body[0];
  const closing = body.at(-1);
  if (
    !(
      (opening === "{" && closing === "}") ||
      (opening === "[" && closing === "]") ||
      (opening === '"' && closing === '"' && body.length >= 2)
    )
  ) {
    return undefined;
  }

  let result: ReturnType<typeof redactJsonText>;
  try {
    result = redactJsonText(body, 0);
  } catch (error) {
    if (error === JSON_DEPTH_EXCEEDED) {
      const leading = line.slice(0, line.length - line.trimStart().length);
      const trailing = line.slice(line.trimEnd().length);
      return `${leading}${JSON_DEPTH_EXCEEDED_LINE}${trailing}`;
    }
    throw error;
  }

  if (result.kind === "invalid") return undefined;
  if (result.kind === "unchanged") return line;
  const leadingWhitespace = line.slice(0, line.length - line.trimStart().length);
  const trailingWhitespace = line.slice(line.trimEnd().length);
  return `${leadingWhitespace}${result.text}${trailingWhitespace}`;
}

export function sanitizeSensitiveLogContent(rawContent: string): string {
  const output: string[] = [];
  let plainTextSegment = "";
  for (const line of rawContent.split(/(?<=\n)/)) {
    const sanitizedJsonLine = sanitizeJsonLine(line);
    if (sanitizedJsonLine === undefined) {
      plainTextSegment += line;
      continue;
    }

    if (plainTextSegment) {
      output.push(sanitizePlainTextLogContent(plainTextSegment));
      plainTextSegment = "";
    }
    output.push(sanitizedJsonLine);
  }

  if (plainTextSegment) {
    output.push(sanitizePlainTextLogContent(plainTextSegment));
  }
  return output.join("");
}

function sanitizePlainTextLogContent(rawContent: string): string {
  return redactJsonStyleValues(redactConnectionStringCredentials(rawContent))
    .replace(
      ASSIGNMENT_STYLE_SENSITIVE_VALUE_REGEX,
      (match, prefix: string, keyName: string, separator: string, rawValue: string) =>
        isSensitiveKeyName(keyName)
          ? `${prefix}${keyName}${separator}${redactValue(rawValue)}`
          : match,
    )
    .replace(
      HEADER_STYLE_SENSITIVE_VALUE_REGEX,
      (match, prefix: string, headerName: string, separator: string, rawValue: string) =>
        isSensitiveKeyName(headerName)
          ? `${prefix}${headerName}${separator}${redactHeaderValue(rawValue)}`
          : match,
    )
    .replace(BEARER_TOKEN_REGEX, `$1${REDACTED_PLACEHOLDER}`)
    .replace(QUERY_TOKEN_REGEX, `$1${REDACTED_PLACEHOLDER}`);
}
