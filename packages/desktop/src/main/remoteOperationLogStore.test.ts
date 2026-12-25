import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildRemoteEnvironmentKey,
  persistedRemoteConnectionOperationsSchema,
  type RemoteTarget,
} from "@tcode/shared";
import { createRemoteOperationLogStore } from "./remoteOperationLogStore.js";

const sshTarget: RemoteTarget = {
  kind: "ssh",
  host: "internal.example",
  port: 2222,
  username: "alice",
  password: "hunter2",
  privateKeyPath: "C:\\Users\\alice\\.ssh\\id_ed25519",
  privateKeyPassphrase: "passphrase-secret",
};

test("失败操作与结构化日志可持久化重读，目标与凭据不落盘且进度合并", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "tcode-remote-operation-store-"));
  const filePath = join(workDir, "remote-operation-logs.json");
  try {
    const store = createRemoteOperationLogStore({ filePath });
    await store.beginOperation({
      webContentsId: 7,
      requestId: "request-failed",
      target: sshTarget,
      timestampMs: 1_000,
    });
    await store.appendLog({
      webContentsId: 7,
      requestId: "request-failed",
      phase: "download",
      level: "info",
      message: "下载开始 http://internal.example/secret-releases",
      timestampMs: 1_100,
    });
    await store.appendLog({
      webContentsId: 7,
      requestId: "request-failed",
      phase: "download",
      level: "info",
      message: "download progress: [server] 10.0% (1.0/10.0 MB)",
      timestampMs: 1_200,
    });
    await store.appendLog({
      webContentsId: 7,
      requestId: "request-failed",
      phase: "download",
      level: "info",
      message: "download progress: [server] 55.0% (5.5/10.0 MB)",
      timestampMs: 1_300,
    });
    await store.failOperation({
      webContentsId: 7,
      requestId: "request-failed",
      code: "remote-download-failed",
      phase: "download",
      message:
        "下载失败：password=hunter2 passphrase=passphrase-secret at C:\\Users\\alice\\.ssh\\id_ed25519",
      timestampMs: 2_000,
    });
    await store.flush();
    const liveOperation = await store.getOperationForRequest({
      webContentsId: 7,
      requestId: "request-failed",
    });
    assert.ok(liveOperation);
    assert.equal(
      await store.getOperationForRequest({
        webContentsId: 8,
        requestId: "request-failed",
      }),
      null,
    );

    const rawFile = await readFile(filePath, "utf8");
    const persisted = persistedRemoteConnectionOperationsSchema.parse(JSON.parse(rawFile));
    assert.equal(persisted.entries.length, 1);
    assert.equal(
      persisted.entries[0]?.key,
      createHash("sha256").update(buildRemoteEnvironmentKey(sshTarget)).digest("hex"),
    );
    for (const sensitive of [
      "internal.example",
      "alice",
      "hunter2",
      "passphrase-secret",
      "id_ed25519",
      "C:\\\\Users",
      "/secret-releases",
    ]) {
      assert.equal(rawFile.includes(sensitive), false, `持久化文件不应包含 ${sensitive}`);
    }

    const reopened = createRemoteOperationLogStore({ filePath });
    const operation = await reopened.getOperationForTarget(sshTarget);
    assert.ok(operation);
    assert.equal(operation.status, "failed");
    assert.equal(operation.phase, "download");
    assert.equal(operation.errorCode, "remote-download-failed");
    assert.match(operation.errorMessage ?? "", /password=\[redacted\]/u);
    assert.equal(operation.errorMessage?.includes("hunter2"), false);
    assert.equal(
      operation.logs.filter((entry) => entry.message.startsWith("download progress: [server]"))
        .length,
      1,
    );
    assert.match(operation.logs.at(-2)?.message ?? "", /55\.0%/u);
    assert.equal(operation.logs.at(-1)?.level, "error");
    const latest = await reopened.getLatestOperation();
    assert.equal(latest?.operationId, operation.operationId);
    assert.equal(
      await reopened.getOperationForRequest({
        webContentsId: 7,
        requestId: "request-failed",
      }),
      null,
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("同一目标成功后清除失败字段，取消记录为 canceled", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "tcode-remote-operation-store-"));
  const filePath = join(workDir, "remote-operation-logs.json");
  try {
    const store = createRemoteOperationLogStore({ filePath });
    await store.beginOperation({
      webContentsId: 1,
      requestId: "request-1",
      target: sshTarget,
      timestampMs: 1_000,
    });
    await store.failOperation({
      webContentsId: 1,
      requestId: "request-1",
      code: "remote-install-failed",
      phase: "install",
      message: "install marker missing",
      timestampMs: 1_100,
    });
    await store.beginOperation({
      webContentsId: 1,
      requestId: "request-2",
      target: sshTarget,
      timestampMs: 2_000,
    });
    await store.completeOperation({
      webContentsId: 1,
      requestId: "request-2",
      message: "远程 ssh workspace 已连接",
      timestampMs: 2_100,
    });
    await store.flush();

    const reopened = createRemoteOperationLogStore({ filePath });
    const succeeded = await reopened.getOperationForTarget(sshTarget);
    assert.ok(succeeded);
    assert.equal(succeeded.status, "succeeded");
    assert.equal(succeeded.errorCode, undefined);
    assert.equal(succeeded.errorMessage, undefined);
    assert.equal(succeeded.finishedAt, 2_100);
    assert.equal(succeeded.logs.at(-1)?.phase, "ready");
    assert.equal(
      await reopened.getOperationForRequest({ webContentsId: 1, requestId: "request-1" }),
      null,
    );

    const dockerTarget: RemoteTarget = { kind: "docker", container: "dev-box" };
    await reopened.beginOperation({
      webContentsId: 1,
      requestId: "request-3",
      target: dockerTarget,
      timestampMs: 3_000,
    });
    await reopened.cancelOperation({
      webContentsId: 1,
      requestId: "request-3",
      message: "已请求取消远程连接",
      timestampMs: 3_100,
    });
    const canceled = await reopened.getOperationForTarget(dockerTarget);
    assert.ok(canceled);
    assert.equal(canceled.status, "canceled");
    assert.equal(canceled.errorCode, undefined);
    assert.equal(canceled.logs.at(-1)?.level, "warn");
    const latest = await reopened.getLatestOperation();
    assert.equal(latest?.targetKind, "docker");
    assert.equal(latest?.status, "canceled");
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("应用重启后按最近一次写入顺序返回 latest 操作", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "tcode-remote-operation-store-"));
  const filePath = join(workDir, "remote-operation-logs.json");
  try {
    const store = createRemoteOperationLogStore({ filePath });
    await store.beginOperation({
      webContentsId: 1,
      requestId: "older",
      target: sshTarget,
      timestampMs: 1_000,
    });
    await store.failOperation({
      webContentsId: 1,
      requestId: "older",
      code: "remote-verify-failed",
      phase: "verify",
      message: "校验失败",
      timestampMs: 1_100,
    });
    await store.beginOperation({
      webContentsId: 1,
      requestId: "newer",
      target: { kind: "docker", container: "newer-box" },
      timestampMs: 2_000,
    });
    await store.failOperation({
      webContentsId: 1,
      requestId: "newer",
      code: "remote-install-failed",
      phase: "install",
      message: "安装失败",
      timestampMs: 2_100,
    });
    await store.flush();

    const reopened = createRemoteOperationLogStore({ filePath });
    const latest = await reopened.getLatestOperation();
    assert.equal(latest?.targetKind, "docker");
    assert.equal(latest?.errorCode, "remote-install-failed");
    assert.equal(latest?.phase, "install");
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("日志上限保持最近 100 条，损坏文件不会阻断恢复入口", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "tcode-remote-operation-store-"));
  const filePath = join(workDir, "remote-operation-logs.json");
  try {
    const store = createRemoteOperationLogStore({ filePath });
    await store.beginOperation({
      webContentsId: 2,
      requestId: "request-logs",
      target: { kind: "wsl", distro: "Ubuntu", user: "dev" },
      timestampMs: 1_000,
    });
    for (let index = 0; index < 105; index += 1) {
      await store.appendLog({
        webContentsId: 2,
        requestId: "request-logs",
        phase: "install",
        level: "info",
        message: `install step ${index}`,
        timestampMs: 1_001 + index,
      });
    }
    await store.appendLog({
      webContentsId: 2,
      requestId: "request-logs",
      phase: "upload",
      level: "info",
      message: "upload progress [sftp] (pkg): 10.0%",
      timestampMs: 1_200,
    });
    await store.appendLog({
      webContentsId: 2,
      requestId: "request-logs",
      phase: "upload",
      level: "info",
      message: "upload progress [sftp] (pkg): 80.0%",
      timestampMs: 1_201,
    });
    await store.flush();

    const operation = await store.getOperationForRequest({
      webContentsId: 2,
      requestId: "request-logs",
    });
    assert.ok(operation);
    assert.equal(operation.logs.length, 100);
    assert.equal(
      operation.logs.filter((entry) => entry.message.startsWith("upload progress")).length,
      1,
    );
    assert.equal(operation.logs.at(-1)?.message, "upload progress [sftp] (pkg): 80.0%");
    assert.equal(
      operation.logs.some((entry) => entry.message.includes("10.0%")),
      false,
    );

    const corruptPath = join(workDir, "corrupt.json");
    await writeFile(corruptPath, "{not-json", "utf8");
    const errors: unknown[] = [];
    const corruptStore = createRemoteOperationLogStore({
      filePath: corruptPath,
      onPersistError: (error) => errors.push(error),
    });
    assert.equal(
      await corruptStore.getOperationForTarget({ kind: "docker", container: "dev-box" }),
      null,
    );
    assert.equal(errors.length, 1);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});
