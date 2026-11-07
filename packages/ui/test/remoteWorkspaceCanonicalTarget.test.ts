import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRemoteWorkspaceIdentity as buildSharedIdentity,
  type RemoteTarget,
} from "@tcode/shared";
import { resolveCanonicalRemoteTarget } from "../src/lib/remoteWorkspaceCanonicalTarget.js";
import { buildRemoteWorkspaceIdentity as buildUiIdentity } from "../src/lib/remoteWorkspaceHistory.js";

test("WSL 目标留空的发行版与用户由会话登记的目标补全", () => {
  const requested: RemoteTarget = { kind: "wsl" };
  const connected: RemoteTarget = { kind: "wsl", distro: "Debian", user: "root" };

  assert.deepEqual(resolveCanonicalRemoteTarget(requested, connected), {
    kind: "wsl",
    distro: "Debian",
    user: "root",
  });
});

test("会话登记的值优先，原始目标只补缺失字段", () => {
  assert.deepEqual(
    resolveCanonicalRemoteTarget(
      { kind: "wsl", distro: "Ubuntu", user: "dev" },
      { kind: "wsl", distro: "Debian" },
    ),
    { kind: "wsl", distro: "Debian", user: "dev" },
  );
});

test("补全后的目标构造出的身份与 Host 校验用的身份一致", () => {
  const canonical = resolveCanonicalRemoteTarget(
    { kind: "wsl", distro: "Debian" },
    { kind: "wsl", distro: "Debian", user: "root" },
  );

  const uiIdentity = buildUiIdentity("/root/demo", canonical);
  assert.equal(uiIdentity, buildSharedIdentity("/root/demo", canonical));
  assert.equal(uiIdentity, "remote:wsl:Debian:root:/root/demo");
});

test("未登记会话目标或会话目标不是 WSL 时保持原始目标", () => {
  const requested: RemoteTarget = { kind: "wsl", distro: "Debian" };

  assert.equal(resolveCanonicalRemoteTarget(requested), requested);
  assert.equal(resolveCanonicalRemoteTarget(requested, null), requested);
  assert.equal(
    resolveCanonicalRemoteTarget(requested, { kind: "docker", container: "dev" }),
    requested,
  );
});

test("SSH 与 Docker 目标原样返回，凭据不丢失", () => {
  const ssh: RemoteTarget = {
    kind: "ssh",
    host: "example.local",
    username: "dev",
    password: "secret",
  };
  const docker: RemoteTarget = { kind: "docker", container: "dev-box" };

  assert.equal(resolveCanonicalRemoteTarget(ssh, { ...ssh, password: undefined }), ssh);
  assert.equal(resolveCanonicalRemoteTarget(docker, docker), docker);
});
