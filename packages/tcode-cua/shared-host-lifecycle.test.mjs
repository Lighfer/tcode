import assert from "node:assert/strict";
import { test } from "node:test";
import { createCuaProductMcpServerResolver } from "./broker-server.js";

function fixture(startGate = Promise.resolve()) {
  const transport = {
    socketPath: "\\\\.\\pipe\\zcode-cua-helper-0123456789abcdef",
    pluginAuthority: "test-window-authority",
  };
  let running = false;
  let starts = 0;
  const host = {
    get running() {
      return running;
    },
    get socketPath() {
      return running ? transport.socketPath : null;
    },
    get pluginAuthority() {
      return transport.pluginAuthority;
    },
    async start() {
      starts++;
      await startGate;
      running = true;
      return { ...transport, pid: 100 };
    },
    async checkHealth() {
      assert.equal(running, true);
    },
    async restartAfterCurrentStartPreservingTransport() {
      return { handle: await this.start(), reused: true };
    },
  };
  return { host, transport, starts: () => starts };
}

test("共享宿主在无显式 MCP 列表时等待 helper，预留 authority 不表示已就绪", async () => {
  const state = fixture();
  const resolver = createCuaProductMcpServerResolver(state.host, {
    windowsTransport: state.transport,
  });
  assert.equal(state.host.running, false);
  assert.equal(await resolver.resolveMcpServers(undefined), undefined);
  assert.equal(state.host.running, true);
  assert.equal(state.starts(), 1);
  const servers = [
    { name: "node_repl", command: "node", args: ["server.js"], env: { USER_VALUE: "keep" } },
  ];
  assert.equal(await resolver.resolveMcpServers(servers), servers);
  assert.deepEqual(
    servers[0].env,
    { USER_VALUE: "keep" },
    "生命周期适配不得向用户配置补发凭据或改变 server",
  );
});

test("共享宿主的并发需求沿用原版启动的 single flight", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const state = fixture(gate);
  const resolver = createCuaProductMcpServerResolver(state.host, {
    windowsTransport: state.transport,
  });
  const requests = [resolver.resolveMcpServers(undefined), resolver.resolveMcpServers([])];
  let completed = 0;
  const results = requests.map((request) =>
    request.then((result) => {
      completed++;
      return result;
    }),
  );
  await new Promise(setImmediate);
  assert.equal(state.starts(), 1);
  assert.equal(state.host.running, false);
  assert.equal(completed, 0, "helper 就绪前不得完成任务的 MCP 解析");
  release();
  assert.deepEqual(await Promise.all(results), [undefined, []]);
  assert.equal(state.starts(), 1);
});

test("共享宿主启动失败时任务解析明确失败，不把预留管道当成就绪", async () => {
  const state = fixture(Promise.reject(new Error("测试 helper 无法启动")));
  const resolver = createCuaProductMcpServerResolver(state.host, {
    windowsTransport: state.transport,
  });
  await assert.rejects(resolver.resolveMcpServers(undefined), /helper|Helper|宿主/);
  assert.equal(state.host.running, false);
});
