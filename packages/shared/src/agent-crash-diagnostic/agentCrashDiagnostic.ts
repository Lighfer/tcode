/**
 * Agent runtime 进程异常退出的诊断：从退出码与 stderr 尾部提取 error 名称、错误码、摘要和指纹。
 * 纯函数、无 IO，供 desktop 稳定性日志和 Host 侧退出提示共用。
 */
import { createHash } from "node:crypto";
import {
  AGENT_CRASH_ERROR_DETAIL_MAX_LENGTH,
  AGENT_OOM_LINE_PATTERN,
  NODE_ERRNO_CODES,
  isAgentDiagnosticNoise,
  normalizeAgentCrashFingerprintSource,
  redactAgentDiagnosticSecrets,
  sanitizeAgentCrashDetail,
  truncateAgentCrashDetail,
} from "./agentCrashPatterns.js";

export {
  AGENT_CRASH_ERROR_DETAIL_MAX_LENGTH,
  redactAgentDiagnosticSecrets,
  sanitizeAgentCrashDetail,
};

/**
 * Chromium / PartitionAlloc 在 Windows 上内存分配失败时用来终止进程的异常码。
 * Agent runtime 以 ELECTRON_RUN_AS_NODE 运行在同一个 Electron 可执行文件里，系统可提交内存耗尽时以它退出且不写 stderr。
 */
export const WINDOWS_NATIVE_OUT_OF_MEMORY_EXIT_CODE = 0xe0000008;

export type AgentProcessExitCause = "native_out_of_memory";

/**
 * 只认能确定说明原因的退出码；Linux/macOS 的 SIGTRAP/SIGKILL 不足以单独定性内存不足。
 */
export function classifyAgentProcessExitCause(
  exitCode: number | null | undefined,
): AgentProcessExitCause | undefined {
  if (typeof exitCode !== "number" || !Number.isFinite(exitCode)) return undefined;
  return exitCode >>> 0 === WINDOWS_NATIVE_OUT_OF_MEMORY_EXIT_CODE
    ? "native_out_of_memory"
    : undefined;
}

export type AgentDiagnosticClass = "oom" | "sqlite" | "errno" | "generic" | "none";

export interface AgentCrashDiagnostic {
  errorName: string;
  errorCode: string;
  errorMessage: string;
  errorStack: string;
  errorFingerprint: string;
  diagnosticClass: AgentDiagnosticClass;
}

export interface AgentProcessExitDiagnosticInput {
  exitCode: number | null;
  signal: string | null;
  stderrTail?: readonly string[];
  workspacePath: string;
}

export interface AgentProcessSpawnDiagnosticInput {
  errorName?: string;
  errorCode?: string;
  errorMessage: string;
  errorStack?: string;
  workspacePath: string;
}

function normalizeAgentDiagnosticSummary(value: string): string {
  return truncateAgentCrashDetail(value.replace(/\\/g, "/").trim());
}

// `code: undefined` 之类对象转储里的字面量不是错误码。
const NON_CODE_LITERALS = new Set(["ERROR", "UNDEFINED", "NULL", "TRUE", "FALSE"]);

function isKnownImplicitErrorCode(code: string): boolean {
  return NODE_ERRNO_CODES.has(code) || code.includes("ERR_") || code.startsWith("SQLITE_");
}

function extractAgentErrorCode(value: string): string {
  const explicit = value.match(/\bcode:\s*["']?([A-Z][A-Z0-9_]+)\b/i)?.[1]?.toUpperCase();
  if (explicit && !NON_CODE_LITERALS.has(explicit)) {
    return explicit;
  }
  return (
    value
      .match(/\b(?:[A-Z]+_ERR_[A-Z0-9_]+|ERR_[A-Z0-9_]+|SQLITE_[A-Z0-9_]+|E[A-Z0-9_]{2,})\b/g)
      ?.find(isKnownImplicitErrorCode) ?? ""
  );
}

function isErrnoCode(errorCode: string): boolean {
  return NODE_ERRNO_CODES.has(errorCode);
}

function isSqliteDiagnostic(value: string, errorCode: string): boolean {
  return (
    /^SQLITE_/i.test(errorCode) ||
    /\bSQLiteError\b|\bSQLite\s+(?:migration|database|initialization|lock)\b|\bdatabase (?:is locked|disk image is malformed)\b/i.test(
      value,
    )
  );
}

function classifyAgentDiagnostic(
  value: string,
  errorCode: string,
  hasUsefulSummary: boolean,
): AgentDiagnosticClass {
  if (AGENT_OOM_LINE_PATTERN.test(value)) {
    return "oom";
  }
  if (isSqliteDiagnostic(value, errorCode)) {
    return "sqlite";
  }
  if (isErrnoCode(errorCode)) {
    return "errno";
  }
  return hasUsefulSummary ? "generic" : "none";
}

export function createAgentCrashFingerprint(parts: string[]): string {
  return createHash("sha256")
    .update(parts.map(normalizeAgentCrashFingerprintSource).join("|"))
    .digest("hex")
    .slice(0, 16);
}

function formatExitCode(exitCode: number): string {
  return `0x${(exitCode >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

export function parseAgentProcessExitDiagnostic(
  event: AgentProcessExitDiagnosticInput,
): AgentCrashDiagnostic {
  const errorStack = sanitizeAgentCrashDetail(
    event.stderrTail?.join("\n") ?? "",
    event.workspacePath,
  );
  if (classifyAgentProcessExitCause(event.exitCode) === "native_out_of_memory") {
    const errorMessage = `Native memory allocation failed (exit code ${formatExitCode(event.exitCode!)})`;
    return {
      errorName: "AgentOutOfMemory",
      errorCode: "ERR_OUT_OF_MEMORY",
      errorMessage,
      errorStack,
      diagnosticClass: "oom",
      errorFingerprint: createAgentCrashFingerprint([
        "AgentOutOfMemory",
        "ERR_OUT_OF_MEMORY",
        errorMessage,
        "",
      ]),
    };
  }
  const lines = errorStack
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  // 排除结构化对象转储与栈帧噪音，按诊断确定性挑选摘要行。
  const usefulLines = lines.filter((line) => !isAgentDiagnosticNoise(line));
  const oomLine = usefulLines.find((line) => AGENT_OOM_LINE_PATTERN.test(line));
  const stackErrorCode = extractAgentErrorCode(errorStack);
  const sqliteLine = usefulLines.find(
    (line) => !/ExperimentalWarning:/i.test(line) && isSqliteDiagnostic(line, stackErrorCode),
  );
  const errnoLine = usefulLines.find((line) => isErrnoCode(extractAgentErrorCode(line)));
  const errorLine =
    oomLine ??
    sqliteLine ??
    errnoLine ??
    usefulLines.find((line) => /^(?:[A-Za-z_$][\w$]*Error|Error):\s*/.test(line)) ??
    usefulLines.find((line) => /\b(?:Exception|fatal|panic|process exited)\b/i.test(line)) ??
    usefulLines[0];
  const errorMatch = errorLine?.match(/^([A-Za-z_$][\w$]*Error|Error):\s*(.*)$/);
  const errorName = oomLine ? "AgentOutOfMemory" : (errorMatch?.[1] ?? "AgentProcessExit");
  const fallbackMessage = `Agent process exited unexpectedly (code=${event.exitCode ?? "null"}, signal=${event.signal ?? "null"})`;
  const errorMessage = normalizeAgentDiagnosticSummary(
    (oomLine ? oomLine.replace(/^FATAL ERROR:\s*/i, "") : errorMatch?.[2]?.trim()) ||
      errorLine ||
      fallbackMessage,
  );
  const errorCode = oomLine
    ? "ERR_OUT_OF_MEMORY"
    : extractAgentErrorCode(`${errorMessage}\n${errorStack}`);
  const diagnosticClass = classifyAgentDiagnostic(
    `${errorMessage}\n${errorStack}`,
    errorCode,
    errorLine != null,
  );
  return {
    errorName,
    errorCode,
    errorMessage,
    errorStack,
    diagnosticClass,
    errorFingerprint: createAgentCrashFingerprint([
      errorName,
      errorCode,
      errorMessage,
      lines.find((line) => line.startsWith("at ")) ?? "",
    ]),
  };
}

export function parseAgentProcessSpawnDiagnostic(
  event: AgentProcessSpawnDiagnosticInput,
): AgentCrashDiagnostic {
  const errorName = event.errorName || "Error";
  const errorCode = event.errorCode ?? "";
  const errorMessage = sanitizeAgentCrashDetail(event.errorMessage, event.workspacePath);
  const errorStack = sanitizeAgentCrashDetail(event.errorStack ?? "", event.workspacePath);
  const diagnosticClass = classifyAgentDiagnostic(
    `${errorMessage}\n${errorStack}`,
    errorCode,
    Boolean(errorMessage),
  );
  return {
    errorName,
    errorCode,
    errorMessage,
    errorStack,
    diagnosticClass,
    errorFingerprint: createAgentCrashFingerprint([
      errorName,
      errorCode,
      errorMessage,
      errorStack.split(/\r?\n/).find((line) => line.trim().startsWith("at ")) ?? "",
    ]),
  };
}
