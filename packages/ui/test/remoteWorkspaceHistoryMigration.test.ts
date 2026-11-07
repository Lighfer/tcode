import assert from "node:assert/strict";
import test from "node:test";
import type { RemoteTarget } from "@tcode/shared";
import {
  buildRemoteWorkspaceSessionMutation,
  buildWorkspaceSessionKey,
  type RemoteWorkspaceSessionEntry,
} from "../src/lib/remoteWorkspaceHistory.js";

const legacyIdentity = "remote:wsl:Debian:/root/demo";
const canonicalIdentity = "remote:wsl:Debian:root:/root/demo";
const canonicalTarget: RemoteTarget = { kind: "wsl", distro: "Debian", user: "root" };

function createLegacyWslEntry(): RemoteWorkspaceSessionEntry {
  return {
    kind: "remote",
    workspacePath: "/root/demo",
    localWorkspacePath: "C:\\Users\\dev\\conversation",
    workspaceIdentity: legacyIdentity,
    target: { kind: "wsl", distro: "Debian" },
    lastOpenedAt: 1_000,
    lastConnectionStatus: "failed",
    lastConnectionError: "旧版本崩溃",
  };
}

function createUnrelatedEntry(): RemoteWorkspaceSessionEntry {
  return {
    kind: "remote",
    workspacePath: "/srv/app",
    workspaceIdentity: "remote:docker:dev-box:/srv/app",
    target: { kind: "docker", container: "dev-box" },
    lastOpenedAt: 500,
    lastConnectionStatus: "connected",
  };
}

test("规范身份替换旧身份条目：旧条目移除，本机路径沿用，其它条目保留", () => {
  const mutation = buildRemoteWorkspaceSessionMutation({
    remoteSessions: [createLegacyWslEntry(), createUnrelatedEntry()],
    workspacePath: "/root/demo",
    workspaceIdentity: canonicalIdentity,
    target: canonicalTarget,
    lastConnectionStatus: "connected",
    touchOpenedAt: true,
    replacesWorkspaceIdentity: legacyIdentity,
  });

  const keys = mutation.nextRemoteSessions.map((entry) => buildWorkspaceSessionKey(entry));
  assert.deepEqual(
    keys.toSorted(),
    [canonicalIdentity, "remote:docker:dev-box:/srv/app"].toSorted(),
  );
  assert.equal(mutation.entry.workspaceIdentity, canonicalIdentity);
  assert.deepEqual(mutation.entry.target, { kind: "wsl", distro: "Debian", user: "root" });
  assert.equal(mutation.entry.localWorkspacePath, "C:\\Users\\dev\\conversation");
  assert.equal(mutation.entry.lastConnectionStatus, "connected");
  assert.equal(mutation.entry.lastConnectionError, undefined);
});

test("不声明替换时旧身份条目仍保留，说明迁移必须显式指定被替换的身份", () => {
  const mutation = buildRemoteWorkspaceSessionMutation({
    remoteSessions: [createLegacyWslEntry()],
    workspacePath: "/root/demo",
    workspaceIdentity: canonicalIdentity,
    target: canonicalTarget,
    lastConnectionStatus: "connected",
    touchOpenedAt: true,
  });

  assert.equal(mutation.nextRemoteSessions.length, 2);
});

test("替换的身份在历史中不存在时按普通新增处理", () => {
  const mutation = buildRemoteWorkspaceSessionMutation({
    remoteSessions: [createUnrelatedEntry()],
    workspacePath: "/root/demo",
    workspaceIdentity: canonicalIdentity,
    target: canonicalTarget,
    lastConnectionStatus: "connected",
    touchOpenedAt: true,
    replacesWorkspaceIdentity: legacyIdentity,
  });

  assert.equal(mutation.nextRemoteSessions.length, 2);
  assert.equal(mutation.entry.localWorkspacePath, undefined);
});

test("被替换条目与新条目共用凭据时，该凭据不进入删除列表", () => {
  const sshTarget: RemoteTarget = {
    kind: "ssh",
    host: "example.local",
    username: "dev",
    password: "新密码",
  };
  const legacySsh: RemoteWorkspaceSessionEntry = {
    kind: "remote",
    workspacePath: "/srv/app",
    workspaceIdentity: "remote:ssh:example.local:22:dev:/srv/app/",
    target: {
      kind: "ssh",
      host: "example.local",
      username: "dev",
      passwordCredentialKey: "credential-legacy",
    },
    lastOpenedAt: 1_000,
    lastConnectionStatus: "connected",
  };

  const mutation = buildRemoteWorkspaceSessionMutation({
    remoteSessions: [legacySsh],
    workspacePath: "/srv/app",
    workspaceIdentity: "remote:ssh:example.local:22:dev:/srv/app",
    target: sshTarget,
    lastConnectionStatus: "connected",
    touchOpenedAt: true,
    replacesWorkspaceIdentity: "remote:ssh:example.local:22:dev:/srv/app/",
  });

  assert.equal(mutation.nextRemoteSessions.length, 1);
  assert.equal(
    mutation.entry.target.kind === "ssh" ? mutation.entry.target.passwordCredentialKey : undefined,
    "credential-legacy",
  );
  assert.deepEqual(mutation.credentialKeysToDelete, []);
  assert.deepEqual(mutation.credentialsToSave, [{ key: "credential-legacy", value: "新密码" }]);
});
