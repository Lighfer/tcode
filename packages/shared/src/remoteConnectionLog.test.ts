import assert from "node:assert/strict";
import test from "node:test";
import {
  getRemoteTransferProgressKey,
  normalizeRemoteConnectionLogMessage,
} from "./remoteConnectionLog.js";

test("normalizeRemoteConnectionLogMessage 去掉时间戳、pid 与普通标签但保留 source-server 阶段前缀", () => {
  assert.equal(
    normalizeRemoteConnectionLogMessage(
      "[2026-12-24 10:00:00.123] [pid:42] [remote-assets] download progress: 12.3% (1.2/10.0 MB)",
    ),
    "download progress: 12.3% (1.2/10.0 MB)",
  );
  assert.equal(
    normalizeRemoteConnectionLogMessage(
      "[2026-12-24 10:00:00.123] [pid:42] [source-server:upload] [ssh] upload progress [sftp] (pkg): 50.0%",
    ),
    "[source-server:upload] upload progress [sftp] (pkg): 50.0%",
  );
});

test("getRemoteTransferProgressKey 按传输类型与资源标识生成键", () => {
  assert.equal(getRemoteTransferProgressKey("download progress: 12.3% (1.2/10.0 MB)"), "download:");
  assert.equal(
    getRemoteTransferProgressKey(
      "[2026-12-24 10:00:00.123] [remote-assets] download progress: [tcode-0.5.0] 12.3% (1.2/10.0 MB)",
    ),
    "download:tcode-0.5.0",
  );
  assert.equal(
    getRemoteTransferProgressKey(
      "[source-server:download] download progress: [first] 10.0% (1.0/10.0 MB)",
    ),
    "download:first",
  );
  assert.notEqual(
    getRemoteTransferProgressKey("download progress: [first] 10.0%"),
    getRemoteTransferProgressKey("download progress: [second] 10.0%"),
  );
  assert.equal(
    getRemoteTransferProgressKey(
      "[ssh] upload progress [sftp] (tcode-archive): 50.0% (5.0/10.0 MB)",
    ),
    "upload:sftp:tcode-archive",
  );
  assert.equal(
    getRemoteTransferProgressKey(
      "[source-server:upload] upload progress [exec] (other): 10.0% (1.0/10.0 MB)",
    ),
    "upload:exec:other",
  );
});

test("getRemoteTransferProgressKey 不把失败、错误或普通文本误判为可合并的进度", () => {
  const nonProgress = [
    "[ssh] upload progress failed: connection reset by peer",
    "download progress: failed at 50.0%",
    "download progress: 50.0% (checksum failed)",
    "upload progress [sftp] (pkg): 50.0% (upload interrupted)",
    "[source-server:verify] download progress 错误：超时",
    "安装失败：download progress 未开始",
    "download progress: connecting",
    "普通日志 download progress: 50%",
  ];
  for (const message of nonProgress) {
    assert.equal(getRemoteTransferProgressKey(message), null, message);
  }
});
