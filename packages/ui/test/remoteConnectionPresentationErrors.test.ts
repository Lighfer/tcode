import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import {
  formatRemoteConnectionError,
  formatRemoteWorkspaceActionError,
} from "../src/lib/remoteConnectionPresentationErrors.js";

function createIntl(dict: Record<string, string>) {
  return {
    formatMessage: ({ id }: { id: string }, values?: Record<string, string | number>) => {
      let message = dict[id] ?? id;
      for (const [key, value] of Object.entries(values ?? {})) {
        message = message.replaceAll(`{${key}}`, String(value));
      }
      return message;
    },
  };
}

const CODE_CASES = [
  ["remote-authentication-failed", "remote.error.authentication"],
  ["remote-authentication-unsupported", "remote.error.authenticationUnsupported"],
  ["remote-host-unreachable", "remote.error.hostUnreachable"],
  ["remote-host-not-found", "remote.error.hostNotFound"],
  ["remote-host-key-changed", "remote.error.hostKeyChanged"],
  ["remote-connection-timeout", "remote.error.connectionTimeout"],
  ["remote-connection-canceled", "remote.error.connectionCanceled"],
  ["remote-platform-unsupported", "remote.error.platformUnsupported"],
  ["remote-preflight-failed", "remote.error.preflightFailed"],
  ["remote-download-failed", "remote.error.downloadFailed"],
  ["source-server-release-dns-failed", "remote.error.sourceServerReleaseDnsFailed"],
  ["remote-verify-failed", "remote.error.verifyFailed"],
  ["remote-extract-failed", "remote.error.extractFailed"],
  ["remote-upload-failed", "remote.error.uploadFailed"],
  ["remote-install-failed", "remote.error.installFailed"],
  ["remote-restart-failed", "remote.error.restartFailed"],
  ["remote-space-insufficient", "remote.error.spaceInsufficient"],
  ["remote-permission-denied", "remote.error.permissionDenied"],
  ["remote-connection-unknown", "remote.error.unknown"],
] as const;

test("已知远程连接错误码按界面语言显示，不把中文泄露到英文界面", () => {
  const en = createIntl(enUS);
  const zh = createIntl(zhCN);
  for (const [code, messageId] of CODE_CASES) {
    const english = formatRemoteConnectionError({
      fallback: "raw-engine-message",
      errorCode: code,
      formatMessage: en.formatMessage,
    });
    const chinese = formatRemoteConnectionError({
      fallback: "raw-engine-message",
      errorCode: code,
      formatMessage: zh.formatMessage,
    });
    assert.equal(english, enUS[messageId]);
    assert.equal(chinese, zhCN[messageId]);
    assert.doesNotMatch(english, /[\u4e00-\u9fff]/u, `${code} 的英文文案含中文`);
  }
});

test("可重试错误附加本地化重试提示，未知码保留原始原因", () => {
  const en = createIntl(enUS);
  const retryable = formatRemoteConnectionError({
    fallback: "raw",
    errorCode: "remote-connection-timeout",
    retryable: true,
    formatMessage: en.formatMessage,
  });
  assert.equal(
    retryable,
    `${enUS["remote.error.connectionTimeout"]} ${enUS["remote.error.retryableHint"]}`,
  );

  assert.equal(
    formatRemoteConnectionError({
      fallback: "spawn wsl.exe ENOENT",
      errorCode: "not-a-real-code",
      formatMessage: en.formatMessage,
    }),
    "spawn wsl.exe ENOENT",
  );
  assert.equal(
    formatRemoteConnectionError({ fallback: "raw", formatMessage: en.formatMessage }),
    "raw",
  );
});

test("手机 bridge 的普通对象错误按 code 翻译，兜底码与无码错误保留可排查原文", () => {
  const en = createIntl(enUS);
  const bridgeError = { message: "SSH 认证失败", code: "remote-authentication-failed" };
  assert.equal(
    formatRemoteWorkspaceActionError(bridgeError, en.formatMessage),
    enUS["remote.error.authentication"],
  );
  assert.equal(
    formatRemoteWorkspaceActionError(
      { message: "spawn wsl.exe ENOENT", code: "remote-connection-unknown" },
      en.formatMessage,
    ),
    "spawn wsl.exe ENOENT",
  );
  assert.equal(
    formatRemoteWorkspaceActionError(new Error("Error: socket hang up"), en.formatMessage),
    "socket hang up",
  );
});
