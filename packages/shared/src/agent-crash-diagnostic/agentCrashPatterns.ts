// Agent 崩溃诊断使用的模式表、errno 白名单与凭据/路径脱敏规则（纯函数、无 IO）。

export const AGENT_CRASH_ERROR_DETAIL_MAX_LENGTH = 4_000;

const AGENT_CRASH_SENSITIVE_ASSIGNMENT_PATTERN =
  /(["']?(?:api[-_]?key|authorization|cookie|credential|password|secret|token)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi;
const AGENT_CRASH_AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
// Cookie 值是多段拼接时，带引号的值只替换到闭合引号并保留引号，以免吞掉同一行后面的 JSON 错误码。
const AGENT_CRASH_COOKIE_PATTERN =
  /(["']?(?:set-)?cookie["']?\s*[:=]\s*)(?:(["'])(?:\\.|(?!\2)[^\\])*\2|[^\r\n]*)/gi;
const AGENT_CRASH_API_KEY_PATTERN = /\b(sk-)[A-Za-z0-9_-]{16,}\b/gi;
const AGENT_CRASH_UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
const AGENT_CRASH_STACK_LOCATION_PATTERN = /:\d+:\d+/g;
const AGENT_CRASH_POSIX_HOME_PATTERN = /\/(?:Users|home)\/[^/\s"'`()[\]{}<>]+/g;
const AGENT_CRASH_WINDOWS_HOME_PATTERN = /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'`()[\]{}<>]+/gi;
const AGENT_CRASH_WINDOWS_ABSOLUTE_PATH_PATTERN =
  /\b[A-Za-z]:[\\/](?:[^\\/\s"'`()[\]{}<>:]+[\\/])*[^\\/\s"'`()[\]{}<>:]+/g;
const AGENT_CRASH_POSIX_ABSOLUTE_PATH_PATTERN =
  /\/(?:[^/\s"'`()[\]{}<>:]+\/)*[^/\s"'`()[\]{}<>:]+/g;
const AGENT_CRASH_KNOWN_PATH_PLACEHOLDER_PATTERN = /<(?:workspace|home)>[^\s"'`()[\]{}<>]*/g;

export const AGENT_OOM_LINE_PATTERN = /\b(?:JavaScript heap out of memory|Reached heap limit)\b/i;

/**
 * util.inspect 打印对象时的单个属性行（`server: 'ESA',`、`responseStatus: 429,`）。
 * 仅过滤字面量值，避免吞掉 `Error: ENOENT: …`。
 */
const AGENT_INSPECTED_PROPERTY_LINE_PATTERN =
  /^["']?[\w$-]+["']?\s*:\s*(?:'[^']*'|"[^"]*"|-?\d[\d.e+-]*|true|false|null|undefined|\*{3}REDACTED\*{3}|<[\w-]+>|\[[\w ]+\])\s*,?$/i;

/** Node / libuv 与 DNS 公开的 errno 名称白名单，避免把响应头文本误当成系统错误码。 */
export const NODE_ERRNO_CODES = new Set([
  "E2BIG",
  "EACCES",
  "EADDRINUSE",
  "EADDRNOTAVAIL",
  "EAFNOSUPPORT",
  "EAGAIN",
  "EAI_ADDRFAMILY",
  "EAI_AGAIN",
  "EAI_BADFLAGS",
  "EAI_BADHINTS",
  "EAI_CANCELED",
  "EAI_FAIL",
  "EAI_FAMILY",
  "EAI_MEMORY",
  "EAI_NODATA",
  "EAI_NONAME",
  "EAI_OVERFLOW",
  "EAI_PROTOCOL",
  "EAI_SERVICE",
  "EAI_SOCKTYPE",
  "EALREADY",
  "EBADF",
  "EBUSY",
  "ECANCELED",
  "ECHARSET",
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EDESTADDRREQ",
  "EEXIST",
  "EFAULT",
  "EFBIG",
  "EFTYPE",
  "EHOSTDOWN",
  "EHOSTUNREACH",
  "EILSEQ",
  "EINTR",
  "EINVAL",
  "EIO",
  "EISCONN",
  "EISDIR",
  "ELOOP",
  "EMFILE",
  "EMLINK",
  "EMSGSIZE",
  "ENAMETOOLONG",
  "ENETDOWN",
  "ENETUNREACH",
  "ENFILE",
  "ENOBUFS",
  "ENODATA",
  "ENODEV",
  "ENOENT",
  "ENOMEM",
  "ENONET",
  "ENOPROTOOPT",
  "ENOSPC",
  "ENOSYS",
  "ENOTCONN",
  "ENOTDIR",
  "ENOTEMPTY",
  "ENOTSOCK",
  "ENOTSUP",
  "ENOTTY",
  "ENXIO",
  "EOVERFLOW",
  "EPERM",
  "EPIPE",
  "EPROTO",
  "EPROTONOSUPPORT",
  "EPROTOTYPE",
  "ERANGE",
  "EREMOTEIO",
  "EROFS",
  "ESHUTDOWN",
  "ESOCKTNOSUPPORT",
  "ESPIPE",
  "ESRCH",
  "ETIMEDOUT",
  "ETXTBSY",
  "EXDEV",
  "EBADMSG",
  "ECHILD",
  "EDEADLK",
  "EDOM",
  "EDQUOT",
  "EIDRM",
  "EINPROGRESS",
  "EMULTIHOP",
  "ENETRESET",
  "ENOEXEC",
  "ENOLCK",
  "ENOLINK",
  "ENOMSG",
  "ENOSR",
  "ENOSTR",
  "EOPNOTSUPP",
  "ESTALE",
  "ETIME",
  "EUNATCH",
  "EWOULDBLOCK",
  "EADDRGETNETWORKPARAMS",
  "EBADFAMILY",
  "EBADFLAGS",
  "EBADHINTS",
  "EBADNAME",
  "EBADQUERY",
  "EBADRESP",
  "EBADSTR",
  "ECANCELLED",
  "EDESTRUCTION",
  "EFILE",
  "EFORMERR",
  "ELOADIPHLPAPI",
  "ENONAME",
  "ENOTFOUND",
  "ENOTIMP",
  "ENOTINITIALIZED",
  "EREFUSED",
  "ESERVFAIL",
  "ETIMEOUT",
]);

export function truncateAgentCrashDetail(value: string): string {
  return value.length > AGENT_CRASH_ERROR_DETAIL_MAX_LENGTH
    ? value.slice(0, AGENT_CRASH_ERROR_DETAIL_MAX_LENGTH)
    : value;
}

function redactRemainingAbsolutePaths(value: string): string {
  const protectedPaths: string[] = [];
  const protectedValue = value.replace(AGENT_CRASH_KNOWN_PATH_PLACEHOLDER_PATTERN, (match) => {
    const index = protectedPaths.push(match) - 1;
    return `TCODE_REDACTED_PATH_${index}_TOKEN`;
  });
  const redacted = protectedValue
    .replace(AGENT_CRASH_WINDOWS_ABSOLUTE_PATH_PATTERN, "<path>")
    .replace(AGENT_CRASH_POSIX_ABSOLUTE_PATH_PATTERN, "<path>");
  return protectedPaths.reduce(
    (result, protectedPath, index) =>
      result.replace(`TCODE_REDACTED_PATH_${index}_TOKEN`, protectedPath),
    redacted,
  );
}

/**
 * Agent stderr / 错误文本里的凭据遮盖：Host 收集 stderr 与桌面进程上报共用这一份规则，
 * 对已处理过的文本保持幂等。
 */
export function redactAgentDiagnosticSecrets(value: string): string {
  return value
    .replace(AGENT_CRASH_AUTH_SCHEME_PATTERN, "$1 <redacted>")
    .replace(AGENT_CRASH_COOKIE_PATTERN, (_match, prefix: string, quote?: string) =>
      quote ? `${prefix}${quote}<redacted>${quote}` : `${prefix}<redacted>`,
    )
    .replace(AGENT_CRASH_SENSITIVE_ASSIGNMENT_PATTERN, (match: string, prefix: string) => {
      const quote = match.charAt(prefix.length);
      return quote === '"' || quote === "'"
        ? `${prefix}${quote}<redacted>${quote}`
        : `${prefix}<redacted>`;
    })
    .replace(AGENT_CRASH_API_KEY_PATTERN, "$1<redacted>");
}

export function sanitizeAgentCrashDetail(value: string, workspacePath: string): string {
  const withoutWorkspace = workspacePath ? value.split(workspacePath).join("<workspace>") : value;
  return truncateAgentCrashDetail(
    redactAgentDiagnosticSecrets(
      redactRemainingAbsolutePaths(
        withoutWorkspace
          .replace(AGENT_CRASH_WINDOWS_HOME_PATTERN, "<home>")
          .replace(AGENT_CRASH_POSIX_HOME_PATTERN, "<home>"),
      ),
    ),
  );
}

export function normalizeAgentCrashFingerprintSource(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(AGENT_CRASH_UUID_PATTERN, "<uuid>")
    .replace(AGENT_CRASH_STACK_LOCATION_PATTERN, ":<line>:<column>")
    .replace(/\bpid\s*[:=]\s*\d+\b/gi, "pid=<pid>")
    .replace(AGENT_CRASH_WINDOWS_ABSOLUTE_PATH_PATTERN, "<path>")
    .replace(AGENT_CRASH_POSIX_ABSOLUTE_PATH_PATTERN, "<path>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1_000);
}

export function isAgentDiagnosticNoise(line: string): boolean {
  return (
    /^(?:\[Object\]\s*,?\s*)+$/i.test(line) ||
    /\[Object\]/i.test(line) ||
    /^node:(?:events|internal)\b/i.test(line) ||
    /^at\s+/i.test(line) ||
    /^\d+:\s*0x[0-9a-f]+\b/i.test(line) ||
    /^\[\d+:0x[0-9a-f]+\]/i.test(line) ||
    /^<---.*--->$/.test(line) ||
    /^-+\s*(?:Native stack trace|JS stacktrace)\s*-+$/i.test(line) ||
    /^\(node:\d+\)\s*ExperimentalWarning:/i.test(line) ||
    /^\(Use `.*--trace-warnings.*\)$/i.test(line) ||
    /^(?:throw er;|Emitted ['"]error['"] event on .* instance at:)$/i.test(line) ||
    /^[}\]]\s*,?$/.test(line) ||
    /^(?:\{|\[)$/.test(line) ||
    /^["']?[\w-]+["']?\s*:\s*(?:\{|\[)$/.test(line) ||
    AGENT_INSPECTED_PROPERTY_LINE_PATTERN.test(line)
  );
}
