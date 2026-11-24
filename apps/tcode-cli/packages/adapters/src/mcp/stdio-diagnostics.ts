import { isUtf8 } from "node:buffer";

import type { Logger } from "@tcode/contracts";

interface StdioOutputDecodeOptions {
  /** 默认取当前进程平台；测试用来固定分支。 */
  platform?: NodeJS.Platform;
  /** 默认取当前进程的区域设置；只在 Windows 回退本地编码时使用。 */
  locale?: string;
}

/**
 * 解码 stdio MCP 子进程的 stderr 字节。
 *
 * 原因：Windows 命令解释器（命令不存在、路径无效等启动失败）按系统 OEM 代码页输出，
 * 中文系统是 GBK（代码页 936），按 UTF-8 解码会得到一串替换字符，设置页和日志都无法阅读。
 * 依据：合法 UTF-8 一律按 UTF-8 处理（Node、Python 等 MCP 服务本身输出 UTF-8）；
 * 只有 Windows 上遇到非法 UTF-8 才回退到按系统语言推断的本地编码。
 * OEM 代码页没有直接的 Node 接口，这里用区域设置推断，推断不到时用单字节编码，ASCII 部分仍可读。
 * 其它平台保持有损 UTF-8 解码，不猜测编码。
 */
export function decodeStdioOutput(bytes: Buffer, options: StdioOutputDecodeOptions = {}): string {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32" || isUtf8(bytes)) return bytes.toString("utf8");

  const locale = options.locale ?? Intl.DateTimeFormat().resolvedOptions().locale;
  return new TextDecoder(resolveWindowsLegacyEncoding(locale)).decode(bytes);
}

/** 按系统语言推断 Windows OEM 代码页对应的 WHATWG 编码标签。 */
function resolveWindowsLegacyEncoding(locale: string): string {
  const tag = locale.toLowerCase();
  if (/^zh-(tw|hk|mo)\b/.test(tag) || tag.includes("hant")) return "big5";
  if (tag.startsWith("zh")) return "gbk";
  if (tag.startsWith("ja")) return "shift_jis";
  if (tag.startsWith("ko")) return "euc-kr";
  return "windows-1252";
}

/** 只清洗即将投影到状态和日志的stdio错误文本，完整凭据（包括引号内空格）不可公开。 */
export function sanitizeMcpStdioStderr(text: string): string {
  const sensitiveKey = String.raw`(?:api[_-]?key|access[_-]?key|secret(?:[_-]?key)?|private[_-]?key|token|password|passwd|pass|mysql_pass|mysql_password)`;
  let result = text.replace(/(bearer\s+)[^\s"']+/gi, "$1[Redacted]");
  result = result.replace(
    /(\bauthorization\b\s*[:=]\s*)(bearer\s+)?[^\r\n]+/gi,
    (_match, prefix: string, bearer: string | undefined) =>
      `${prefix}${bearer ? "Bearer " : ""}[Redacted]`,
  );
  result = result.replace(new RegExp(`([?&]${sensitiveKey}=)[^&\\s]+`, "gi"), "$1[Redacted]");
  result = result.replace(
    new RegExp(`(["']${sensitiveKey}["']\\s*:\\s*)(["'])(?:(?!\\2).)*\\2`, "gi"),
    "$1$2[Redacted]$2",
  );
  result = result.replace(
    new RegExp(`(\\b${sensitiveKey}\\b\\s*[:=]\\s*)(["']?)[^\\s"',;)}]+`, "gi"),
    "$1$2[Redacted]",
  );
  return result.replace(/([a-z][a-z0-9+.-]*:\/\/)[^:\s/@]+:[^@\s/]+@/gi, "$1[Redacted]@");
}

/** 捕获同次stdio尾部并在公开前统一脱敏，不保存协议或连接状态。 */
export function attachMcpStdioLogging(
  name: string,
  transport: object,
  logger: Logger | undefined,
  maxChars: number,
): () => string | undefined {
  // 保留原始字节而不是逐块解码：分块边界可能切开多字节字符，
  // 也需要整段判断是 UTF-8 还是 Windows 本地编码。
  // 上限按每字符最多 4 字节折算，最终展示仍按字符数截取尾部。
  const stderrBuffer = createBoundedByteBuffer(maxChars * 4);
  const stderr = (
    transport as {
      stderr?: { on(event: "data", handler: (chunk: Buffer) => void): void };
    }
  ).stderr;
  stderr?.on("data", (chunk) => {
    stderrBuffer.append(chunk);
    logger?.debug("MCP stdio stderr", {
      event: "mcp.stdio.stderr",
      mcpServerName: name,
      stderr: sanitizeMcpStdioStderr(decodeStdioOutput(chunk)).slice(0, maxChars),
    });
  });
  return () => {
    const { bytes, truncated } = stderrBuffer.read();
    if (bytes.length === 0) return undefined;
    const text = decodeStdioOutput(bytes);
    // 尾部截断可能把 VE_SPEECH_MCP_TOKEN=... 切成 KEN=...，键名正则匹配不到会泄露值。
    // 截断后丢弃第一行残片，保证脱敏看到的每一行都完整。
    // 行边界含 \r（进度条只用 \r 刷新）。尾部完全没有换行时（单个超长行），
    // 空白/分隔符可能位于带引号的凭证值内部（KEN="a b" 的 b），从那里恢复会丢失键名和引号上下文而泄露后缀，
    // 没有可靠的字段边界就不输出，只保留传输错误。
    if (truncated) {
      const lineEnd = text.search(/[\r\n]/);
      if (lineEnd < 0) return undefined;
      return sanitizeMcpStdioStderr(text.slice(lineEnd + 1)).slice(-maxChars);
    }
    // 生产日志里单独的 Connection closed 无法定位 stdio MCP 子进程退出原因。
    // 只在失败事件附带尾部 stderr，并先脱敏，避免把凭据或高频输出写入生产日志。
    return sanitizeMcpStdioStderr(text).slice(-maxChars);
  };
}

function createBoundedByteBuffer(maxBytes: number): {
  append(chunk: Buffer): void;
  read(): { bytes: Buffer; truncated: boolean };
} {
  let value = Buffer.alloc(0);
  let truncated = false;
  return {
    append(chunk: Buffer) {
      if (chunk.length === 0) return;
      value = Buffer.concat([value, chunk]);
      if (value.length > maxBytes) {
        let start = value.length - maxBytes;
        // 截断点落在 UTF-8 多字节字符中间时后移到字符边界，
        // 否则残缺的开头会让整段被误判为非 UTF-8。
        while (start < value.length && (value[start]! & 0xc0) === 0x80) start += 1;
        value = value.subarray(start);
        truncated = true;
      }
    },
    read() {
      return { bytes: value, truncated };
    },
  };
}
