import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeRemoteConnectionError,
  type RemoteConnectionErrorCode,
  type RemoteDeployPhase,
} from "./errors.js";

test("每个部署阶段都有稳定兜底错误码，并保留原始原因", () => {
  const expected: Record<RemoteDeployPhase, RemoteConnectionErrorCode> = {
    preflight: "remote-preflight-failed",
    download: "remote-download-failed",
    verify: "remote-verify-failed",
    extract: "remote-extract-failed",
    upload: "remote-upload-failed",
    install: "remote-install-failed",
    restart: "remote-restart-failed",
  };

  for (const [phase, code] of Object.entries(expected) as Array<
    [RemoteDeployPhase, RemoteConnectionErrorCode]
  >) {
    const failure = normalizeRemoteConnectionError(
      { message: `${phase} stage failed`, phase },
      phase,
    );
    assert.equal(failure.code, code);
    assert.equal(failure.phase, phase);
    assert.match(failure.message, new RegExp(`${phase} stage failed`, "u"));
  }
});

test("显式领域错误码优先于内层系统错误，仍保留部署阶段", () => {
  const cause = Object.assign(new Error("connect ECONNREFUSED 10.0.0.8:22"), {
    code: "ECONNREFUSED",
  });
  const failure = normalizeRemoteConnectionError({
    message: "认证失败",
    code: "remote-authentication-failed",
    phase: "preflight",
    cause,
  });

  assert.equal(failure.code, "remote-authentication-failed");
  assert.equal(failure.phase, "preflight");
  assert.equal(failure.message, "认证失败");
});

test("阶段包装不会遮蔽 cause 中更具体的连接原因", () => {
  const cause = Object.assign(new Error("connect ECONNREFUSED 10.0.0.8:22"), {
    code: "ECONNREFUSED",
  });
  const failure = normalizeRemoteConnectionError({
    message: "failed to fetch manifest",
    code: "remote-download-failed",
    phase: "download",
    cause,
  });

  assert.equal(failure.code, "remote-host-unreachable");
  assert.equal(failure.phase, "download");
  assert.match(failure.message, /failed to fetch manifest/u);
  assert.match(failure.message, /ECONNREFUSED/u);
});

test("阶段兜底码不遮蔽消息中的系统原因，无更具体原因时仍返回阶段码", () => {
  const diskFull = normalizeRemoteConnectionError({
    message: "install failed: No space left on device",
    code: "remote-install-failed",
    phase: "install",
  });
  assert.equal(diskFull.code, "remote-space-insufficient");
  assert.equal(diskFull.phase, "install");

  const generic = normalizeRemoteConnectionError({
    message: "install script exited unexpectedly",
    code: "remote-install-failed",
    phase: "install",
  });
  assert.equal(generic.code, "remote-install-failed");
  assert.equal(generic.phase, "install");
});

test("AggregateError 内部的可识别错误码可被保留", () => {
  const aggregate = Object.assign(new Error("all attempts failed"), {
    errors: [
      new Error("first failed"),
      Object.assign(new Error("permission denied"), { code: "EACCES" }),
    ],
  });
  const failure = normalizeRemoteConnectionError({
    message: "install failed",
    phase: "install",
    cause: aggregate,
  });

  assert.equal(failure.code, "remote-permission-denied");
  assert.equal(failure.phase, "install");
});

test("显式 ETIMEDOUT 归为连接超时，安装或重启阶段的就绪超时文本归入当前阶段", () => {
  const networkTimeout = normalizeRemoteConnectionError({
    message: "connect ETIMEDOUT",
    code: "ETIMEDOUT",
    phase: "restart",
  });
  assert.equal(networkTimeout.code, "remote-connection-timeout");
  assert.equal(networkTimeout.phase, "restart");

  const restartTimeout = normalizeRemoteConnectionError({
    message: "Handshake timeout: no tcode-hello received within timeout",
    phase: "restart",
  });
  assert.equal(restartTimeout.code, "remote-restart-failed");
  assert.equal(restartTimeout.phase, "restart");

  const installTimeout = normalizeRemoteConnectionError({
    message: "Timed out waiting for remote install marker",
    phase: "install",
  });
  assert.equal(installTimeout.code, "remote-install-failed");
  assert.equal(installTimeout.phase, "install");
});

test("连接失败消息统一脱敏，不保留密码、URL 或私钥路径", () => {
  const failure = normalizeRemoteConnectionError({
    message:
      "download http://10.0.0.8:8080/releases/server.tar.gz failed: password=hunter2 privateKey=/home/alice/.ssh/id_rsa at /home/alice/.ssh/id_rsa",
    phase: "download",
  });

  assert.equal(failure.phase, "download");
  assert.equal(failure.message.includes("hunter2"), false);
  assert.equal(failure.message.includes("10.0.0.8"), false);
  assert.equal(failure.message.includes("alice"), false);
  assert.equal(failure.message.includes("id_rsa"), false);
  assert.match(failure.message, /\[redacted-url\]/u);
  assert.match(failure.message, /password=\[redacted\]/u);
  assert.match(failure.message, /\[redacted-path\]/u);
});

test("兼容不带 code 或 phase 的旧 Host 失败消息", () => {
  const authFailure = normalizeRemoteConnectionError({
    message: "all configured authentication methods failed",
  });
  assert.equal(authFailure.code, "remote-authentication-failed");
  assert.equal(authFailure.phase, undefined);

  const legacyFailure = normalizeRemoteConnectionError("远程连接失败");
  assert.equal(legacyFailure.code, "remote-connection-unknown");
  assert.equal(legacyFailure.phase, undefined);
  assert.equal(legacyFailure.message, "远程连接失败");
});

test("发布清单下载域名解析失败保留独立错误码，不误归为 SSH 主机不存在", () => {
  const dnsCause = Object.assign(new Error("getaddrinfo ENOTFOUND release.example"), {
    code: "ENOTFOUND",
  });
  const failure = normalizeRemoteConnectionError({
    message: "Unable to resolve remote release manifest",
    code: "source-server-release-dns-failed",
    phase: "download",
    cause: dnsCause,
  });

  assert.equal(failure.code, "source-server-release-dns-failed");
  assert.equal(failure.phase, "download");
});
