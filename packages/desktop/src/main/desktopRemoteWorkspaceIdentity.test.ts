import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRemoteWorkspaceIdentity, type RemoteTarget } from "@tcode/shared";
import {
  resolveBindWorkspaceIdentity,
  resolveConnectWorkspaceIdentity,
} from "./desktopRemoteWorkspaceIdentity.js";

const resolvedWslTarget: RemoteTarget = { kind: "wsl", distro: "Debian", user: "root" };
const rawWslIdentity = "remote:wsl:Debian:/root/demo";
const canonicalWslIdentity = "remote:wsl:Debian:root:/root/demo";

describe("连接阶段的工作区身份解析", () => {
  it("WSL 用户留空的原始身份会改写为实际目标对应的身份，并记录原值", () => {
    const resolved = resolveConnectWorkspaceIdentity({
      target: resolvedWslTarget,
      workspacePath: "/root/demo",
      workspaceIdentity: rawWslIdentity,
    });

    assert.equal(resolved.workspaceIdentity, canonicalWslIdentity);
    assert.equal(resolved.correctedFrom, rawWslIdentity);
    assert.equal(
      resolved.workspaceIdentity,
      buildRemoteWorkspaceIdentity("/root/demo", resolvedWslTarget),
    );
  });

  it("发行版留空的原始身份同样按解析后的发行版改写", () => {
    const resolved = resolveConnectWorkspaceIdentity({
      target: resolvedWslTarget,
      workspacePath: "/root/demo",
      workspaceIdentity: "remote:wsl:default:/root/demo",
    });

    assert.equal(resolved.workspaceIdentity, canonicalWslIdentity);
    assert.equal(resolved.correctedFrom, "remote:wsl:default:/root/demo");
  });

  it("已经与实际目标一致的身份保持不变且不报告改写", () => {
    const resolved = resolveConnectWorkspaceIdentity({
      target: resolvedWslTarget,
      workspacePath: "/root/demo",
      workspaceIdentity: canonicalWslIdentity,
    });

    assert.deepEqual(resolved, { workspaceIdentity: canonicalWslIdentity });
  });

  it("未给出身份时返回空，由 Host 按同一规则构造", () => {
    assert.deepEqual(
      resolveConnectWorkspaceIdentity({ target: resolvedWslTarget, workspacePath: "/root/demo" }),
      {},
    );
    assert.deepEqual(
      resolveConnectWorkspaceIdentity({
        target: resolvedWslTarget,
        workspacePath: "/root/demo",
        workspaceIdentity: "   ",
      }),
      {},
    );
  });

  it("未给出路径时按连接根目录判断，与 Host 默认值一致", () => {
    const resolved = resolveConnectWorkspaceIdentity({
      target: resolvedWslTarget,
      workspaceIdentity: "remote:wsl:Debian:/",
    });

    assert.equal(resolved.workspaceIdentity, "remote:wsl:Debian:root:/");
    assert.equal(resolved.correctedFrom, "remote:wsl:Debian:/");
  });

  it("SSH 与 Docker 目标的合法身份保持不变", () => {
    const ssh: RemoteTarget = {
      kind: "ssh",
      host: "Example.Local",
      port: 2222,
      username: "dev",
    };
    const sshIdentity = buildRemoteWorkspaceIdentity("/srv/app", ssh);
    assert.deepEqual(
      resolveConnectWorkspaceIdentity({
        target: ssh,
        workspacePath: "/srv/app",
        workspaceIdentity: sshIdentity,
      }),
      { workspaceIdentity: sshIdentity },
    );

    const docker: RemoteTarget = { kind: "docker", container: "dev-box" };
    const dockerIdentity = buildRemoteWorkspaceIdentity("/work", docker);
    assert.deepEqual(
      resolveConnectWorkspaceIdentity({
        target: docker,
        workspacePath: "/work",
        workspaceIdentity: dockerIdentity,
      }),
      { workspaceIdentity: dockerIdentity },
    );
  });
});

describe("绑定阶段的工作区身份校验", () => {
  it("与会话目标一致的身份原样返回", () => {
    assert.equal(
      resolveBindWorkspaceIdentity({
        sessionId: "session-1",
        target: resolvedWslTarget,
        workspacePath: "/root/demo",
        workspaceIdentity: canonicalWslIdentity,
      }),
      canonicalWslIdentity,
    );
  });

  it("未给出身份时按会话目标构造", () => {
    assert.equal(
      resolveBindWorkspaceIdentity({
        sessionId: "session-1",
        target: resolvedWslTarget,
        workspacePath: "/root/demo",
      }),
      canonicalWslIdentity,
    );
  });

  it("身份与会话目标不一致时失败，并在消息里写明双方取值", () => {
    assert.throws(
      () =>
        resolveBindWorkspaceIdentity({
          sessionId: "session-9",
          target: resolvedWslTarget,
          workspacePath: "/root/demo",
          workspaceIdentity: rawWslIdentity,
        }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /sessionId=session-9/);
        assert.ok(error.message.includes(`workspaceIdentity=${rawWslIdentity}`));
        assert.ok(error.message.includes(`当前连接对应的身份=${canonicalWslIdentity}`));
        assert.match(error.message, /workspacePath=\/root\/demo/);
        return true;
      },
    );
  });
});
