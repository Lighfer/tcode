import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBrowserControlMainBridge } from "./browserControlMainBridge.js";

// 回归：Host 把浏览器命令发给 Main 时必须原样带上 controlScopeId。
// Main 的 BrowserGuestManager 对没有 scope 的 openScope / releaseScope 一律拒绝，
// 桥丢失该字段会让应用内浏览器的 tab 命令全部失败。
type Posted = Record<string, unknown>;

function createBridge(options: { timeoutMs?: number } = {}) {
  const posted: Posted[] = [];
  const bridge = createBrowserControlMainBridge({
    getBackendIdentity: () => ({ id: "iab:b1", generation: 1 }),
    postToMain: (message) => {
      posted.push(message as unknown as Posted);
    },
    ...options,
  });
  return { bridge, posted };
}

describe("Host→Main 浏览器执行桥保持 controlScopeId", () => {
  it("openScope 发往 Main 的消息携带原 controlScopeId，结果回传后调用方得到 scope 状态", async () => {
    const { bridge, posted } = createBridge();
    const pending = bridge.execute({
      requestId: "r1",
      sessionId: "s1",
      browserId: "iab:b1",
      browserGeneration: 1,
      controlScopeId: "scope-1",
      command: { method: "openScope" },
    });
    assert.equal(posted.length, 1);
    assert.equal(posted[0]?.controlScopeId, "scope-1");
    await bridge.handleResult({
      requestId: "r1",
      result: { ok: true, elapsedMs: 0, scope: { id: "scope-1", state: "open" } },
    });
    assert.equal((await pending).scope?.state, "open");
    bridge.dispose();
  });

  it("业务命令与 releaseScope 沿用同一个 controlScopeId", async () => {
    const { bridge, posted } = createBridge();
    const commands = [
      { requestId: "r1", command: { method: "list" } },
      { requestId: "r2", command: { method: "releaseScope", closeTabs: true } },
    ] as const;
    const pending = commands.map(({ requestId, command }) =>
      bridge.execute({ requestId, sessionId: "s1", controlScopeId: "scope-1", command }),
    );
    assert.deepEqual(
      posted.map((message) => message.controlScopeId),
      ["scope-1", "scope-1"],
    );
    for (const { requestId } of commands) {
      await bridge.handleResult({ requestId, result: { ok: true, elapsedMs: 0 } });
    }
    await Promise.all(pending);
    bridge.dispose();
  });

  it("超时后发出的反向取消消息沿用同一个 controlScopeId", async () => {
    const { bridge, posted } = createBridge({ timeoutMs: 20 });
    const result = await bridge.execute({
      requestId: "r1",
      sessionId: "s1",
      controlScopeId: "scope-1",
      command: { method: "list" },
    });
    assert.equal(result.ok, false);
    assert.equal(posted.length, 2);
    const cancel = posted[1] as { controlScopeId?: string; command?: { method?: string } };
    assert.equal(cancel.command?.method, "cancelRequest");
    assert.equal(cancel.controlScopeId, "scope-1");
    bridge.dispose();
  });

  it("后端身份未就绪时 openScope 被明确拒绝，并回报同一个 scope", async () => {
    const posted: Posted[] = [];
    const bridge = createBrowserControlMainBridge({
      getBackendIdentity: () => undefined,
      postToMain: (message) => {
        posted.push(message as unknown as Posted);
      },
    });
    const result = await bridge.execute({
      requestId: "r1",
      sessionId: "s1",
      controlScopeId: "scope-1",
      command: { method: "openScope" },
    });
    assert.equal(result.ok, false);
    assert.deepEqual(result.scope, { id: "scope-1", state: "rejected" });
    assert.equal(posted.length, 0, "身份未就绪时不得向 Main 发送请求");
    bridge.dispose();
  });
});
