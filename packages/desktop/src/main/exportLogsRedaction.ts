/**
 * 导出日志的脱敏规则。
 *
 * 纯函数集合，不依赖 Electron；规则说明见 export-logs.spec.md。
 * `exportLogs.ts` 在流式复制每个文本日志时逐块调用 `sanitizeSensitiveLogContent`。
 */

export const REDACTED_PLACEHOLDER = "***REDACTED***";
// 敏感键名“族”：只要键名里包含这些子串就视为敏感（兜底通配），
// 从而覆盖自定义命名（如 db_password、my_secret、x-conn-string 等）而不必逐个精确列举。
// 注意：`token` / `auth` 等是宽松子串，配合下方白名单排除误伤项（如 input_tokens、author）。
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
// 白名单：命中敏感子串但实际并非密钥的常见键名，避免脱掉排障需要的上下文。
// 不能把任意 "*_tokens" 都白名单化，否则 access_tokens/session_tokens 会被原样导出；
// max_tokens/budget_tokens 是模型输出与思考预算，不是凭据，需保留用于判断 provider 请求是否撞限；
// 因此这里只放行明确的 LLM token 计数/预算字段，以及 author/authority 这类含 "auth" 的普通词。
//
// 计数键由“限定词 + tokens”构成：OpenAI 兼容接口有 max_completion_tokens、prompt_tokens_details，
// Anthropic 有 cache_creation_input_tokens，这些复合写法都由下面的限定词按任意顺序拼出。
// 键里只要出现清单之外的词（access、session、id、api、bearer 等）就不放行，仍按凭据脱敏。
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
  "accepted(?:_|-)?prediction",
  "rejected(?:_|-)?prediction",
  "tool(?:_|-)?use",
  "text",
  "audio",
  "image",
].join("|");
// 末尾可带 _details：prompt_tokens_details 等是计数明细对象，里面全是计数。
const LLM_TOKEN_COUNT_KEY_PATTERN = `(?:(?:${TOKEN_COUNT_QUALIFIER_PATTERN})(?:_|-)?)+tokens(?:(?:_|-)details)?`;
const NON_SENSITIVE_KEY_NAME_ALLOWLIST_REGEX = new RegExp(
  `^(?:public(?:_|-)?key|keywords?|tokenizer|token(?:_|-)?count|${LLM_TOKEN_COUNT_KEY_PATTERN}|author(?:s|ity|ed)?)$`,
  "i",
);

export function isSensitiveKeyName(keyName: string): boolean {
  if (NON_SENSITIVE_KEY_NAME_ALLOWLIST_REGEX.test(keyName)) {
    return false;
  }
  return SENSITIVE_KEY_NAME_REGEX.test(keyName);
}

// 以下正则先宽松捕获“键名 + 值”，再由 isSensitiveKeyName 决定是否脱敏，
// 这样键名黑名单不再是硬编码列表，而是“敏感族 + 通配 + 白名单例外”。
const JSON_STYLE_SENSITIVE_VALUE_REGEX =
  /(["'])([A-Za-z0-9_.-]+)\1(\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,\r\n}\]]+)/g;
const ASSIGNMENT_STYLE_SENSITIVE_VALUE_REGEX =
  /((?:^|\n)[ \t]*)([A-Za-z0-9_.-]+)([ \t]*=[ \t]*)([^\r\n#]+)/g;
const HEADER_STYLE_SENSITIVE_VALUE_REGEX =
  /((?:^|\n)[ \t]*)([A-Za-z0-9-]+)([ \t]*:[ \t]*)([^\r\n]+)/g;
const BEARER_TOKEN_REGEX = /(Bearer\s+)([^\s"']+)/g;
const QUERY_TOKEN_REGEX =
  /([?&](?:key|api(?:_|-)?key|access(?:_|-)?token|refresh(?:_|-)?token|token|password|passwd|pwd|secret|client(?:_|-)?secret|auth(?:_|-)?token|session(?:_|-)?token)=)([^&#\s]+)/gi;
// 按“值形态”脱敏：连接串 scheme://user:pass@host 里的凭据部分，
// 不依赖键名即可覆盖 postgres/mysql/mongodb/redis/amqp 等数据库连接信息。保留 scheme 与 host 便于排障。
// 用户名段允许为空以覆盖 redis://:password@host；口令段贪婪匹配到最后一个 @（host 段不含 @），
// 这样口令里含裸 @（如 P@ssw0rd）也能整段脱敏，不残留片段。
const CONNECTION_STRING_CREDENTIALS_REGEX =
  /\b([a-z][a-z0-9+.-]*:\/\/)([^:/\s]*):([^/\s]+)@(?=[^@/\s])/gi;

// JSON 的非字符串字面量：数字、布尔、null。
const JSON_BARE_LITERAL_REGEX = /^(?:-?\d[\d.eE+-]*|true|false|null)$/;

/**
 * 替换键值里的值部分，保留值两侧的空白与原有引号。
 *
 * @param jsonKeyQuote 键名在源文本里的引号；仅 JSON 风格的键值传入。
 * 值本身没有引号、又是数字/布尔/null 时，占位符沿用键名的引号：
 * 裸占位符会让 `"max_tokens": 32000` 这样的 JSON 行脱敏后无法解析。
 */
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
  // postgres://admin:secret@host → postgres://***REDACTED***:***REDACTED***@host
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

function redactJsonValue(value: unknown, state: { changed: boolean }): unknown {
  if (typeof value === "string") {
    const redacted = redactValueShapes(value);
    if (redacted !== value) {
      state.changed = true;
    }
    return redacted;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item, state));
  }

  if (value !== null && typeof value === "object") {
    // 用 fromEntries 重建对象：JSON.parse 可能产生名为 __proto__ 的自有属性，
    // 逐个赋值会改写原型而丢掉这个键。
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (isSensitiveKeyName(key)) {
          // 无论原值是字符串、数字、布尔、null、对象还是数组，都整体换成字符串占位符，
          // 保证结果仍是合法 JSON，也不会残留对象里的明文。
          state.changed = true;
          return [key, REDACTED_PLACEHOLDER];
        }
        return [key, redactJsonValue(child, state)];
      }),
    );
  }

  return value;
}

/**
 * 整行是 JSON 对象或数组时按结构脱敏，保证脱敏后仍是合法 JSON。
 *
 * @returns 脱敏后的整行（保留首尾空白与行尾符）；没有命中时原样返回；
 * 不是 JSON（被截断、普通文本）时返回 `undefined`，由调用方走文本模式。
 */
function sanitizeJsonLine(line: string): string | undefined {
  const body = line.trim();
  const opening = body[0];
  const closing = body.at(-1);
  if (!((opening === "{" && closing === "}") || (opening === "[" && closing === "]"))) {
    return undefined;
  }

  let redacted: unknown;
  const state = { changed: false };
  try {
    redacted = redactJsonValue(JSON.parse(body), state);
  } catch {
    // 解析失败是预期分支（日志被截断或不是 JSON），嵌套过深导致递归失败时同样退回文本模式；
    // 文本模式的脱敏更保守，不会漏掉密钥，且这里是逐行高频路径，不逐行记日志。
    return undefined;
  }

  if (!state.changed) {
    return line;
  }
  const leadingWhitespace = line.slice(0, line.length - line.trimStart().length);
  const trailingWhitespace = line.slice(line.trimEnd().length);
  return `${leadingWhitespace}${JSON.stringify(redacted)}${trailingWhitespace}`;
}

export function sanitizeSensitiveLogContent(rawContent: string): string {
  // 能整行解析为 JSON 的记录（运行日志、模型请求记录）按结构脱敏，保证每行仍是合法 JSON；
  // 其余行归并成连续的文本段，交给正则脱敏，保留 `key:\n value` 这类跨行写法的匹配。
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
  // 导出日志不能按文件原样拷贝：会把用户配置和协议日志里的 token/apiKey 一并带出。
  // 线上排障需要“保留文件结构和上下文”，但不应该泄露密钥本体；
  // 这里在导出阶段统一对常见敏感值做脱敏，字段和日志行仍完整保留，支持继续定位问题。
  // 键名不再是硬编码黑名单，而是“敏感键名族 + 子串通配 + 白名单例外”（isSensitiveKeyName），
  // 并叠加按值形态的连接串脱敏，以覆盖数据库连接串等自定义命名的敏感信息。
  return redactConnectionStringCredentials(rawContent)
    .replace(
      JSON_STYLE_SENSITIVE_VALUE_REGEX,
      (match, quote: string, keyName: string, separator: string, rawValue: string) =>
        isSensitiveKeyName(keyName)
          ? `${quote}${keyName}${quote}${separator}${redactValue(rawValue, quote)}`
          : match,
    )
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
