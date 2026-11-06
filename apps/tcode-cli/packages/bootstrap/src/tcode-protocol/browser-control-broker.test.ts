// CLI 侧浏览器控制 broker 的 scope 生命周期契约：
// 带 controlScopes 能力的后端（桌面应用内浏览器）必须先 openScope、命令携带同一 controlScopeId、
// closeSession 时发送 releaseScope 并等待 owner 确认；不带该能力的后端（headless cdp）不得出现 scope 字段。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createProtocolBrowserControlBroker } from "./browser-control-broker.js";

type Params = Record<string, any>;
type Sent = { method: string; params: Params };
type ExecuteBehavior = (params: Params) => Params;

interface Harness {
  sent: Sent[];
  broker: ReturnType<typeof createProtocolBrowserControlBroker>;
  setExecuteBehavior(fn: ExecuteBehavior): void;
}

const IAB = {
  id: "iab:test-backend",
  generation: 1,
  type: "iab",
  name: "应用内浏览器",
  capabilities: { browser: [], tab: [] },
  metadata: { controlScopes: "1" },
};
const CDP = {
  id: "cdp:test-backend",
  generation: 1,
  type: "cdp",
  name: "TCode Headless Chromium",
  capabilities: { browser: [], tab: [] },
  metadata: { launchMode: "managed" },
};

function createHarness(sessionIds: string[]): Harness {
  const sent: Sent[] = [];
  let behavior: ExecuteBehavior = (params) => {
    const command = params.command?.method;
    if (command === "openScope")
      return { ok: true, scope: { id: params.controlScopeId, state: "open" } };
    if (command === "releaseScope")
      return { ok: true, scope: { id: params.controlScopeId, state: "released" } };
    return { ok: true, data: { echoed: command } };
  };
  const sessions = new Map(
    sessionIds.map((id) => [
      id,
      {
        workspace: { workspacePath: "C:\\fixture\\workspace" },
        deliveryKind: "desktop-continuous",
      },
    ]),
  );
  const context: any = {
    sessions,
    deps: {},
    async requestClient(method: string, params: Params) {
      sent.push({ method, params });
      if (method.endsWith("browserList")) return { browsers: [IAB, CDP] };
      return behavior(params);
    },
  };
  const broker = createProtocolBrowserControlBroker(context);
  return { sent, broker, setExecuteBehavior: (fn) => (behavior = fn) };
}

// closeSession 在端口里是可选能力；这份契约要求 broker 必须实现它，缺失时直接失败而不是静默跳过。
function closeSession(target: { closeSession?(input: any): Promise<void> }, input: Params) {
  assert.ok(target.closeSession, "broker 必须实现 closeSession");
  return target.closeSession(input);
}
const executeCommands = (sent: Sent[]) =>
  sent.filter((item) => item.method.endsWith("browserExecute")).map((item) => item.params);

function listTabs(browserId: string, sessionId: string): any {
  return {
    browserId,
    browserGeneration: 1,
    sessionId,
    turnId: "turn_1",
    command: { method: "listTabs" },
  };
}

describe("browser control broker scope lifecycle", () => {
  it("带 controlScopes 的后端：先 openScope，命令携带同一 controlScopeId，closeSession 发送 releaseScope", async () => {
    const { sent, broker } = createHarness(["sess_a"]);
    await broker.list({ sessionId: "sess_a" } as any);
    const result = await broker.execute(listTabs(IAB.id, "sess_a"));
    assert.equal((result as any).ok, true);

    const calls = executeCommands(sent);
    assert.equal(calls[0].command.method, "openScope");
    const scopeId = calls[0].controlScopeId;
    assert.match(scopeId, /^[0-9a-f-]{36}$/);
    assert.equal(calls[1].command.method, "listTabs");
    assert.equal(
      calls[1].controlScopeId,
      scopeId,
      "业务命令必须携带与 openScope 相同的 controlScopeId",
    );

    await closeSession(broker, { sessionId: "sess_a", turnId: "turn_1" });
    const release = executeCommands(sent).at(-1)!;
    assert.equal(release.command.method, "releaseScope");
    assert.equal(release.controlScopeId, scopeId);

    const before = sent.length;
    await closeSession(broker, { sessionId: "sess_a" });
    assert.equal(sent.length, before, "重复 closeSession 必须幂等（连接记录已清除，不再发送请求）");
  });

  it("不带 controlScopes 的后端（headless cdp）：不出现 scope 字段，closeSession 走普通 closeSession", async () => {
    const { sent, broker } = createHarness(["sess_b"]);
    await broker.list({ sessionId: "sess_b" } as any);
    await broker.execute(listTabs(CDP.id, "sess_b"));
    await closeSession(broker, { sessionId: "sess_b", turnId: "turn_1" });

    const calls = executeCommands(sent);
    assert.deepEqual(
      calls.map((call) => call.command.method),
      ["listTabs", "closeSession"],
    );
    for (const call of calls) assert.equal("controlScopeId" in call, false);
  });

  it("不同会话在同一后端上使用互不相同的 scope", async () => {
    const { sent, broker } = createHarness(["sess_c", "sess_d"]);
    await broker.list({ sessionId: "sess_c" } as any);
    for (const sessionId of ["sess_c", "sess_d"]) {
      await broker.execute(listTabs(IAB.id, sessionId));
    }
    const opens = executeCommands(sent).filter((call) => call.command.method === "openScope");
    assert.equal(opens.length, 2);
    assert.notEqual(opens[0].controlScopeId, opens[1].controlScopeId);
    assert.notEqual(opens[0].sessionId, opens[1].sessionId);
  });

  it("openScope 被明确拒绝：命令报错，且不留下需要释放的连接记录", async () => {
    const { sent, broker, setExecuteBehavior } = createHarness(["sess_e"]);
    setExecuteBehavior((params) => ({
      ok: false,
      scope: { id: params.controlScopeId, state: "rejected" },
      error: { message: "拒绝建立" },
    }));
    await broker.list({ sessionId: "sess_e" } as any);
    await assert.rejects(broker.execute(listTabs(IAB.id, "sess_e")), /拒绝建立/);
    const before = sent.length;
    await closeSession(broker, { sessionId: "sess_e" });
    assert.equal(sent.length, before, "被拒绝的 scope 不应再发送 releaseScope");
  });

  it("releaseScope 未得到 owner 确认：closeSession 抛出聚合错误，并保留连接供重试", async () => {
    const { sent, broker, setExecuteBehavior } = createHarness(["sess_f"]);
    await broker.list({ sessionId: "sess_f" } as any);
    await broker.execute(listTabs(IAB.id, "sess_f"));
    setExecuteBehavior((params) =>
      params.command.method === "releaseScope"
        ? { ok: true, scope: { id: params.controlScopeId, state: "open" } }
        : { ok: true },
    );
    await assert.rejects(closeSession(broker, { sessionId: "sess_f" }), AggregateError);

    setExecuteBehavior((params) => ({
      ok: true,
      scope: { id: params.controlScopeId, state: "released" },
    }));
    const before = sent.length;
    await closeSession(broker, { sessionId: "sess_f" });
    assert.ok(sent.length > before, "确认失败后连接仍在，重试必须再次发送 releaseScope");
    assert.equal(executeCommands(sent).at(-1)!.command.method, "releaseScope");
  });

  it("独立子会话 closeSession 以 closeTabs=true 释放 scope", async () => {
    const { sent, broker } = createHarness(["sess_parent"]);
    await broker.list({ sessionId: "sess_parent" } as any);
    const child = broker.forChildSession!({
      childSessionId: "sess_child",
      parentSessionId: "sess_parent",
      tabOwner: "child",
    } as any);
    await child.execute(listTabs(IAB.id, "sess_child"));
    await closeSession(child, { sessionId: "sess_child", turnId: "turn_1" });
    const release = executeCommands(sent).at(-1)!;
    assert.equal(release.command.method, "releaseScope");
    assert.equal(release.command.closeTabs, true);
  });
});
