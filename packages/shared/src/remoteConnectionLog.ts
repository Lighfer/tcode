function redactUnquotedPath(value: string): string {
  // 裸路径可能含空格，不能把空格后的用户名/目录当成正文放行。只保留机器可识别的
  // 诊断尾部和已经脱敏的字段；其他无法消歧的尾部继续保守过滤，生产者应给路径加引号。
  const suffix =
    value.match(
      /(?:\s+(?:failed with exit code -?\d+|permission denied|no space left on device|read-only file system|[\w-]+=\[redacted\]))+\.?$/iu,
    )?.[0] ?? "";
  return `[redacted-path]${suffix}`;
}

/**
 * Bug 原因：已知秘密曾按子串替换，短密码（如 `dev`）会把固定文案 `device` 改成
 * `[redacted]ice`，看日志即可反推出密码。秘密必须按完整 token 匹配：秘密首/尾是
 * ASCII 单词字符时，相邻字符不能也是 ASCII 单词字符；中文等非 ASCII 字符仍视为边界。
 */
function secretTokenPattern(secret: string): RegExp {
  const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const before = /^\w/.test(secret) ? "(?<!\\w)" : "";
  const after = /\w$/.test(secret) ? "(?!\\w)" : "";
  return new RegExp(`${before}${escaped}${after}`, "g");
}

/** 用户可见连接日志共用的过滤边界；过滤过程不保留原始敏感副本。 */
export function sanitizeRemoteConnectionLog(
  message: string,
  secrets: readonly string[] = [],
): string {
  let result = message;
  for (const secret of secrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    result = result.replace(secretTokenPattern(secret), "[redacted]");
  }
  return (
    result
      .replace(/-----BEGIN [\s\S]*?-----END [^-]+-----/g, "[redacted]")
      // Header 里的 Basic/Cookie 值可含空格和分号，按单个 token 截断会泄漏剩余凭据。
      // 只有带引号的键按结构字段处理；普通 Header 一律遮蔽到行尾，包含带引号值之后的内容。
      .replace(
        /(["'](?:authorization|(?:set-)?cookie)["'][ \t]*[:=][ \t]*)(?:\[redacted\](?=[,}\]\r\n]|$)|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\r\n]*)/gi,
        "$1[redacted]",
      )
      .replace(/(\b(?:authorization|(?:set-)?cookie)[ \t]*[:=][ \t]*)[^\r\n]*/gi, "$1[redacted]")
      .replace(/\b(Bearer|Basic)[ \t]+[^\s,"'};]+/gi, "$1 [redacted]")
      .replace(
        /(["']?(?:[\w-]*token|[\w-]*api[_-]?key|[\w-]*secret|password|passphrase|privateKey|credentialRef|credentialId|profileId|sourceServerId|serverId|deviceId)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;}]+)/gi,
        "$1[redacted]",
      )
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted]")
      .replace(/(?:https?|wss?|file):\/\/[^\s"'<>]+/gi, "[redacted-url]")
      // 引号提供精确边界，保留后续正文；无引号时不能靠空格猜测路径结束位置。
      .replace(/"(?:~?\/|[A-Za-z]:[\\/]|\\\\)(?:\\[^\r\n]|[^"\\\r\n])*"/g, "[redacted-path]")
      .replace(/'(?:~?\/|[A-Za-z]:[\\/]|\\\\)[^'\r\n]*'/g, "[redacted-path]")
      .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\r\n"'<>]+/g, redactUnquotedPath)
      .replace(
        /(^|[\s("'=:[])(~?\/[^\r\n"'<>),;]+)/g,
        (_match, prefix: string, path: string) => `${prefix}${redactUnquotedPath(path)}`,
      )
      // oxlint-disable-next-line no-control-regex -- 清除终端 ANSI 控制序列，用户日志只保留可读文本。
      .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
      .trim()
  );
}

/**
 * 连接日志展示前的统一前缀归一化：去掉时间戳、pid 与普通日志标签，
 * 但保留 `[source-server:<phase>]`——它是阶段状态，不是普通前缀。
 */
export function normalizeRemoteConnectionLogMessage(message: string): string {
  let rest = message
    .replace(/^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\]\s*/u, "")
    .replace(/^\[pid:\d+\]\s*/u, "")
    .trim();
  let preservedPhasePrefix = "";
  // 阶段前缀保留，但夹带的普通组件标签仍要剥离，否则进度行无法按传输键归并。
  for (;;) {
    const match = /^\[([^\]]+)\]\s*/u.exec(rest);
    if (!match) return `${preservedPhasePrefix}${rest}`.trim();
    if (match[1]!.startsWith("source-server:")) preservedPhasePrefix += match[0];
    rest = rest.slice(match[0].length);
  }
}

const TRANSFER_PROGRESS_VALUE = String.raw`(?:\d+(?:\.\d+)?\s*%|\d+(?:\.\d+)?\s*MB\b)`;
const PROGRESS_FAILURE_PATTERN =
  /\b(?:fail(?:ed|ing|ure)?|error|abort(?:ed)?|cancel(?:ed|led)?|denied|timeout|timed\s*out|refused|reset|interrupted)\b|失败|错误|取消|超时|中断/iu;
const DOWNLOAD_PROGRESS_PATTERN = new RegExp(
  String.raw`^download progress:\s*(?:\[([^\]]+)\]\s*)?(${TRANSFER_PROGRESS_VALUE})(.*)$`,
  "iu",
);
const UPLOAD_PROGRESS_PATTERN = new RegExp(
  String.raw`^upload progress(?: \[([^\]]+)\])?(?: \((.+)\))?:\s*(${TRANSFER_PROGRESS_VALUE})(.*)$`,
  "iu",
);

/**
 * 上传/下载进度的传输键（传输类型 + 资源标识）；不是进度消息时返回 null。
 * 同一键只保留最新一行：Host 与 UI 共用同一规则。消息可带 `[source-server:<phase>]` 前缀；
 * 失败或普通文本即使包含 “download progress:” 字样也不生成键，避免与进度行误合并。
 */
export function getRemoteTransferProgressKey(message: string): string | null {
  const normalized = normalizeRemoteConnectionLogMessage(message);
  const progressMessage = normalized.replace(/^(?:\[source-server:[^\]]+\]\s*)+/u, "").trim();
  const downloadMatch = DOWNLOAD_PROGRESS_PATTERN.exec(progressMessage);
  if (downloadMatch) {
    // 带失败原因的日志即使以进度数值开头也不能并进进度行，否则最新错误会被后续进度覆盖。
    if (PROGRESS_FAILURE_PATTERN.test(downloadMatch[3] ?? "")) return null;
    return `download:${downloadMatch[1]?.trim() ?? ""}`;
  }
  const uploadMatch = UPLOAD_PROGRESS_PATTERN.exec(progressMessage);
  if (!uploadMatch) return null;
  if (PROGRESS_FAILURE_PATTERN.test(uploadMatch[4] ?? "")) return null;
  return `upload:${uploadMatch[1]?.trim() ?? ""}:${uploadMatch[2]?.trim() ?? ""}`;
}
