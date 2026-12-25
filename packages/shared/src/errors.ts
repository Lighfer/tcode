import { sanitizeRemoteConnectionLog } from "./remoteConnectionLog.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeErrorCode(value: unknown): string | undefined {
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }

  return undefined;
}

function getErrorCandidate(error: unknown): unknown {
  if (!isRecord(error) || !("error" in error) || !isRecord(error.error)) {
    return error;
  }

  if ("message" in error.error || "code" in error.error) {
    return error.error;
  }

  return error;
}

function combineFailureMessages(primary: string, nested: string): string {
  if (!primary) {
    return nested;
  }
  if (!nested || primary.includes(nested)) {
    return primary;
  }
  return `${primary}: ${nested}`;
}

export interface NormalizedUnknownError {
  message: string;
  code?: string;
}

/** 远端部署与连接的执行阶段；用于结构化日志和错误归因，不引入持久化设备状态。 */
export const REMOTE_DEPLOY_PHASES = [
  "preflight",
  "download",
  "verify",
  "extract",
  "upload",
  "install",
  "restart",
] as const;
export type RemoteDeployPhase = (typeof REMOTE_DEPLOY_PHASES)[number];

export function isRemoteDeployPhase(value: unknown): value is RemoteDeployPhase {
  return typeof value === "string" && REMOTE_DEPLOY_PHASES.some((phase) => phase === value);
}

/** 当前远端连接与部署边界可稳定识别的失败，不包含设备或Host业务状态。 */
export const REMOTE_CONNECTION_ERROR_CODES = [
  "remote-authentication-failed",
  "remote-authentication-unsupported",
  "remote-host-unreachable",
  "remote-host-not-found",
  "remote-host-key-changed",
  "remote-connection-timeout",
  "remote-connection-canceled",
  "remote-platform-unsupported",
  "remote-preflight-failed",
  "remote-download-failed",
  "source-server-release-dns-failed",
  "remote-verify-failed",
  "remote-extract-failed",
  "remote-upload-failed",
  "remote-install-failed",
  "remote-restart-failed",
  "remote-space-insufficient",
  "remote-permission-denied",
  "remote-connection-unknown",
] as const;
export type RemoteConnectionErrorCode = (typeof REMOTE_CONNECTION_ERROR_CODES)[number];

const REMOTE_CONNECTION_ERROR_CODE_SET = new Set<string>(REMOTE_CONNECTION_ERROR_CODES);

/** 仅用于跨Host/RPC边界保留已知分类；其它错误继续原有中文提示。 */
export function isRemoteConnectionErrorCode(value: unknown): value is RemoteConnectionErrorCode {
  return typeof value === "string" && REMOTE_CONNECTION_ERROR_CODE_SET.has(value);
}

/** 各部署阶段未识别失败时的兜底错误码。 */
export const REMOTE_DEPLOY_PHASE_ERROR_CODES: Record<RemoteDeployPhase, RemoteConnectionErrorCode> =
  {
    preflight: "remote-preflight-failed",
    download: "remote-download-failed",
    verify: "remote-verify-failed",
    extract: "remote-extract-failed",
    upload: "remote-upload-failed",
    install: "remote-install-failed",
    restart: "remote-restart-failed",
  };

const REMOTE_DEPLOY_PHASE_ERROR_CODE_SET = new Set<string>(
  Object.values(REMOTE_DEPLOY_PHASE_ERROR_CODES),
);

const REMOTE_SYSTEM_ERROR_CODES: Record<string, RemoteConnectionErrorCode> = {
  ECONNREFUSED: "remote-host-unreachable",
  EHOSTUNREACH: "remote-host-unreachable",
  ENETUNREACH: "remote-host-unreachable",
  ECONNRESET: "remote-host-unreachable",
  ETIMEDOUT: "remote-connection-timeout",
  ENOTFOUND: "remote-host-not-found",
  EAI_AGAIN: "remote-host-not-found",
  ENOSPC: "remote-space-insufficient",
  EACCES: "remote-permission-denied",
  EPERM: "remote-permission-denied",
  ABORT_ERR: "remote-connection-canceled",
  ERR_SSH_HOST_KEY_MISMATCH: "remote-host-key-changed",
};

export interface RemoteConnectionFailure {
  code: RemoteConnectionErrorCode;
  message: string;
  phase?: RemoteDeployPhase;
  retryable?: boolean;
}

/**
 * 归一化远端连接/部署失败，保留白名单错误码、部署阶段与脱敏后的底层原因。
 *
 * 优先级：显式且可识别的领域错误码 > 内层 cause/errors 中更具体的非阶段码 > 系统错误码与
 * 消息特征 > 当前部署阶段兜底码。安装/重启阶段等待远端服务就绪的超时文本归入阶段失败，
 * 显式 ETIMEDOUT 仍按传输超时处理。消息统一脱敏，不保留凭据、URL 或用户路径。
 */
export function normalizeRemoteConnectionError(
  error: unknown,
  phase?: RemoteDeployPhase,
): RemoteConnectionFailure {
  const seen = new Set<unknown>();

  function visit(
    value: unknown,
    applyPhaseFallback: boolean,
    inheritedPhase?: RemoteDeployPhase,
  ): RemoteConnectionFailure {
    if (isRecord(value)) {
      if (seen.has(value)) {
        return {
          code: "remote-connection-unknown",
          message: "Remote connection failed",
          ...(inheritedPhase ? { phase: inheritedPhase } : {}),
        };
      }
      seen.add(value);
    }

    const record = isRecord(value) ? value : {};
    const rawMessage =
      typeof value === "string"
        ? value
        : typeof record.message === "string"
          ? record.message
          : typeof record.error === "string"
            ? record.error
            : "";
    const message = rawMessage.trim();
    const rawCode = typeof record.code === "string" ? record.code : "";
    const explicitCode = isRemoteConnectionErrorCode(rawCode) ? rawCode : undefined;
    const recordPhase = isRemoteDeployPhase(record.phase) ? record.phase : undefined;
    const resolvedPhase =
      recordPhase ?? inheritedPhase ?? (applyPhaseFallback && phase ? phase : undefined);
    const retryable = typeof record.retryable === "boolean" ? record.retryable : undefined;
    const makeResult = (
      code: RemoteConnectionErrorCode,
      text = message,
    ): RemoteConnectionFailure => ({
      code,
      message: sanitizeRemoteConnectionLog(text) || "Remote connection failed",
      ...(resolvedPhase ? { phase: resolvedPhase } : {}),
      ...(retryable !== undefined ? { retryable } : {}),
    });

    // 适配器已确认的非阶段领域原因优先于内层错误与文本猜测。
    if (
      explicitCode &&
      explicitCode !== "remote-connection-unknown" &&
      !REMOTE_DEPLOY_PHASE_ERROR_CODE_SET.has(explicitCode)
    ) {
      return makeResult(explicitCode);
    }

    const children: unknown[] = [];
    if (Array.isArray(record.errors)) {
      children.push(...record.errors);
    }
    if (record.cause !== undefined) {
      children.push(record.cause);
    }
    if (record.error !== undefined) {
      children.push(record.error);
    }
    for (const child of children) {
      const nested = visit(child, false, resolvedPhase);
      if (
        nested.code !== "remote-connection-unknown" &&
        !REMOTE_DEPLOY_PHASE_ERROR_CODE_SET.has(nested.code)
      ) {
        return makeResult(nested.code, combineFailureMessages(message, nested.message));
      }
    }

    let code: RemoteConnectionErrorCode | undefined =
      explicitCode && !REMOTE_DEPLOY_PHASE_ERROR_CODE_SET.has(explicitCode)
        ? explicitCode
        : undefined;
    if (!code) {
      code = REMOTE_SYSTEM_ERROR_CODES[rawCode];
    }
    if (!code && record.name === "AbortError") {
      code = "remote-connection-canceled";
    }
    if (
      !code &&
      /all configured authentication methods failed|authentication failed|SSH\s*认证失败/iu.test(
        message,
      )
    ) {
      code = "remote-authentication-failed";
    }
    if (
      !code &&
      /\b(?:ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET)\b|connection refused|no route to host/iu.test(
        message,
      )
    ) {
      code = "remote-host-unreachable";
    }

    const phaseFallbackCode =
      applyPhaseFallback && resolvedPhase
        ? REMOTE_DEPLOY_PHASE_ERROR_CODES[resolvedPhase]
        : undefined;
    const deployPhaseContext = resolvedPhase !== undefined;
    if (
      !code &&
      (/\bETIMEDOUT\b/iu.test(message) ||
        (!deployPhaseContext && /timed? out|timeout/iu.test(message)))
    ) {
      code = "remote-connection-timeout";
    }
    if (!code && /\b(?:ENOTFOUND|EAI_AGAIN)\b|could not resolve hostname/iu.test(message)) {
      code = "remote-host-not-found";
    }
    if (!code && /no space left on device|\bENOSPC\b/iu.test(message)) {
      code = "remote-space-insufficient";
    }
    if (!code && /permission denied|read-only file system/iu.test(message)) {
      code = "remote-permission-denied";
    }
    if (
      !code &&
      /REMOTE HOST IDENTIFICATION HAS CHANGED|host key verification failed/iu.test(message)
    ) {
      code = "remote-host-key-changed";
    }
    if (!code && /canceled|cancelled|已取消/iu.test(message)) {
      code = "remote-connection-canceled";
    }

    return makeResult(code ?? explicitCode ?? phaseFallbackCode ?? "remote-connection-unknown");
  }

  return visit(error, true, phase);
}

/** 失败日志级别：取消使用 warn，其余可识别失败使用 error。 */
export function remoteConnectionFailureLogLevel(code: RemoteConnectionErrorCode): "warn" | "error" {
  return code === "remote-connection-canceled" ? "warn" : "error";
}

export const TCODE_FILE_LOCK_TIMEOUT_ERROR_CODE = "TCODE_FILE_LOCK_TIMEOUT" as const;

export function stringifyUnknownValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null) {
    return "null";
  }
  if (value === undefined) {
    return "undefined";
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }

  try {
    const serialized = JSON.stringify(value);
    if (serialized !== undefined) {
      return serialized;
    }
  } catch {
    // 某些协议错误对象会带循环引用。
    // 这里吞掉 JSON 序列化异常，避免在展示原始错误时再制造第二个错误。
  }

  return String(value);
}

export function normalizeUnknownError(error: unknown): NormalizedUnknownError {
  const candidate = getErrorCandidate(error);
  if (candidate instanceof Error) {
    const errorWithCode = candidate as Error & { code?: unknown };
    return {
      // 有些运行时 Error.message 可能为空字符串。
      // 这里按 message -> name -> String 的顺序兜底，确保前端始终能拿到可展示的文本。
      message: candidate.message || candidate.name || String(candidate),
      code: normalizeErrorCode(errorWithCode.code),
    };
  }

  if (isRecord(candidate)) {
    const code = "code" in candidate ? normalizeErrorCode(candidate.code) : undefined;
    const message =
      "message" in candidate
        ? stringifyUnknownValue(candidate.message)
        : stringifyUnknownValue(candidate);

    return {
      message:
        message !== "undefined" && message.length > 0 ? message : stringifyUnknownValue(candidate),
      code,
    };
  }

  return {
    message: stringifyUnknownValue(candidate),
  };
}

export function isTCodeFileLockTimeoutError(error: unknown): boolean {
  return normalizeUnknownError(error).code === TCODE_FILE_LOCK_TIMEOUT_ERROR_CODE;
}

/**
 * 不可自动重试的 workspace TCode Agent 预热错误模式列表。
 *
 * 这些错误代表确定性的配置/安装/鉴权问题，继续重试不会变好。
 * 同时用于 MCP-fallback 降级判断：命中这些模式时不做 MCP 降级，因为错误与 MCP 无关。
 */
export const NON_RETRYABLE_WORKSPACE_PREPARE_ERROR_PATTERNS = [
  "binary 未找到",
  "未正确安装",
  "binary not found",
  "not installed",
  "initialize 前进程已退出",
  "initialize 超时",
  "进程启动失败",
  "optional dependency was not installed",
  "Cannot find package '@openai/codex-",
  "Missing optional dependency @openai/codex-",
  "Missing Codex runtime files",
  "Gemini API key is missing or not configured",
  "Please fix the configuration file(s)",
  "Expected property name or '}' in JSON",
  "已暂停自动重试",
] as const;

/**
 * 额外的不可 MCP-fallback 降级的错误模式。
 *
 * session/new 超时属于 agent 自身启动/登录卡住，和 MCP 无关，降级也没用。
 */
export const NON_MCP_FALLBACK_EXTRA_ERROR_PATTERNS = ["session/new 超时"] as const;

const OPENCODE_RUNTIME_CRASH_ERROR_PATTERNS = [
  "opencode runtime 崩溃",
  "opencode runtime crashed",
  "bun has crashed",
  "segmentation fault",
  "panic(main thread)",
  "code=3221226505",
] as const;

/**
 * 判断错误消息是否代表确定性失败，不应自动重试 workspace TCode Agent 预热。
 */
export function isNonRetryableWorkspacePrepareError(errorMessage: string): boolean {
  const normalizedMessage = errorMessage.toLowerCase();
  return NON_RETRYABLE_WORKSPACE_PREPARE_ERROR_PATTERNS.some((pattern) =>
    normalizedMessage.includes(pattern.toLowerCase()),
  );
}

/**
 * 判断 OpenCode 是否命中 Bun/运行时崩溃。
 *
 * 这类错误不同于配置缺失：短时间内重建进程可能恢复，但连续出现时应停止自动重试，
 * 避免 UI 只显示泛化的 “connection closed” 并把用户拖进 5/5 的无意义等待。
 */
export function isOpenCodeRuntimeCrashError(errorMessage: string): boolean {
  const normalizedMessage = errorMessage.toLowerCase();
  return OPENCODE_RUNTIME_CRASH_ERROR_PATTERNS.some((pattern) =>
    normalizedMessage.includes(pattern.toLowerCase()),
  );
}
