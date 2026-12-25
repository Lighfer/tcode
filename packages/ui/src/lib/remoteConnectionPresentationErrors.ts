import { isRemoteConnectionErrorCode, type RemoteConnectionErrorCode } from "@tcode/shared";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import { getErrorMessage } from "@/lib/errorMessage.js";

type FormatMessage = IntlInstance["formatMessage"];

const MESSAGE_ID_BY_CODE: Record<RemoteConnectionErrorCode, string> = {
  "remote-authentication-failed": "remote.error.authentication",
  "remote-authentication-unsupported": "remote.error.authenticationUnsupported",
  "remote-host-unreachable": "remote.error.hostUnreachable",
  "remote-host-not-found": "remote.error.hostNotFound",
  "remote-host-key-changed": "remote.error.hostKeyChanged",
  "remote-connection-timeout": "remote.error.connectionTimeout",
  "remote-connection-canceled": "remote.error.connectionCanceled",
  "remote-platform-unsupported": "remote.error.platformUnsupported",
  "remote-preflight-failed": "remote.error.preflightFailed",
  "remote-download-failed": "remote.error.downloadFailed",
  "source-server-release-dns-failed": "remote.error.sourceServerReleaseDnsFailed",
  "remote-verify-failed": "remote.error.verifyFailed",
  "remote-extract-failed": "remote.error.extractFailed",
  "remote-upload-failed": "remote.error.uploadFailed",
  "remote-install-failed": "remote.error.installFailed",
  "remote-restart-failed": "remote.error.restartFailed",
  "remote-space-insufficient": "remote.error.spaceInsufficient",
  "remote-permission-denied": "remote.error.permissionDenied",
  "remote-connection-unknown": "remote.error.unknown",
};

function readErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

/**
 * 把带公开错误码的远程连接失败翻译成当前语言。没有已知码时保留原文，
 * 因为未知异常（例如 spawn wsl.exe ENOENT）的 message 往往才是唯一有用的原因。
 */
export function formatRemoteConnectionError(params: {
  fallback: string;
  errorCode?: string;
  retryable?: boolean;
  formatMessage: FormatMessage;
}): string {
  const code = params.errorCode;
  if (!code || !isRemoteConnectionErrorCode(code)) return params.fallback;
  const message = params.formatMessage({ id: MESSAGE_ID_BY_CODE[code] });
  return params.retryable === true
    ? `${message} ${params.formatMessage({ id: "remote.error.retryableHint" })}`
    : message;
}

/**
 * 远程项目操作（重连、选目录、新建任务）失败时给用户看的文字。
 *
 * 原因：这些出口原来直接显示 error.message，连接失败消息可能来自主进程或手机 bridge
 * 的中文提示，不跟随界面语言；现在按结构化 code 翻译。bridge 返回的是普通对象，
 * 因此按属性读取 code，不使用 instanceof。
 */
export function formatRemoteWorkspaceActionError(
  error: unknown,
  formatMessage: FormatMessage,
): string {
  const fallback = getErrorMessage(
    error && typeof error === "object" && "message" in error ? error.message : error,
  );
  const code = readErrorCode(error);
  // remote-connection-unknown 是兜底码：翻成「连接失败」会丢掉 message 里唯一有用的原因。
  if (!code || !isRemoteConnectionErrorCode(code) || code === "remote-connection-unknown") {
    return fallback;
  }
  return formatRemoteConnectionError({ fallback, errorCode: code, formatMessage });
}
