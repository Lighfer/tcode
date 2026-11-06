import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tcodeBrowserExecuteParamsSchema } from "@tcode/shared";
import { buildBrowserExecuteRelayInput } from "./tcodeAgentBrowserExecuteRelay.js";

// 回归：Agent 经 interaction/browserExecute 发来的 controlScopeId 曾在 Host 中继处被丢弃，
// Main 收到不带 scope 的 openScope 后拒绝，应用内浏览器上的 tab 命令全部失败。
const defaults = {
  workspaceKey: "default-key",
  workspacePath: "C:/work/space",
} as const;

function parse(input: unknown) {
  return tcodeBrowserExecuteParamsSchema.parse(input);
}

describe("Host browserExecute 中继保持 controlScopeId", () => {
  for (const command of [
    { method: "openScope" },
    { method: "list" },
    { method: "releaseScope", closeTabs: true },
  ] as const) {
    it(`${command.method} 携带的 controlScopeId 原样到达执行器`, () => {
      const input = buildBrowserExecuteRelayInput(
        parse({ requestId: "r1", sessionId: "s1", controlScopeId: "scope-1", command }),
        defaults,
      );
      assert.equal(input.controlScopeId, "scope-1");
      assert.deepEqual(input.command, command);
    });
  }

  it("旧调用方缺省 controlScopeId 时入参不含该键", () => {
    const input = buildBrowserExecuteRelayInput(
      parse({ requestId: "r1", sessionId: "s1", command: { method: "list" } }),
      defaults,
    );
    assert.equal("controlScopeId" in input, false);
  });

  it("协议 schema 接受的全部字段都出现在中继入参里", () => {
    const sample = {
      controlScopeId: "scope-1",
      requestId: "r1",
      sessionId: "s1",
      turnId: "t1",
      browserId: "iab:b1",
      browserGeneration: 3,
      workspaceKey: "remote-identity",
      workspacePath: "D:/remote/path",
      workspaceIdentity: "remote-identity",
      remoteSessionId: "remote-1",
      clientMode: "web-remote-replayable",
      sessionContext: "cached",
      command: { method: "list" },
    } as const;
    // 协议新增字段时，这里会先失败，提醒同步中继与样例，避免再次出现静默丢字段。
    const schemaKeys = Object.keys(tcodeBrowserExecuteParamsSchema.shape).sort();
    assert.deepEqual(Object.keys(sample).sort(), schemaKeys, "样例必须覆盖 schema 的全部字段");
    const input = buildBrowserExecuteRelayInput(parse(sample), defaults);
    assert.deepEqual({ ...input }, sample);
  });

  it("未带 workspace 与模式字段时使用会话默认值", () => {
    const input = buildBrowserExecuteRelayInput(
      parse({ requestId: "r1", sessionId: "s1", command: { method: "list" } }),
      { ...defaults, workspaceIdentity: "default-identity" },
    );
    assert.equal(input.workspaceKey, "default-key");
    assert.equal(input.workspacePath, "C:/work/space");
    assert.equal(input.workspaceIdentity, "default-identity");
    assert.equal(input.clientMode, "desktop-continuous");
    assert.equal(input.sessionContext, "live");
  });
});
