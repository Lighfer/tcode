import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpPort, McpServerConfig } from "@tcode/contracts";
import { createMcpConnectionPool } from "./pool.js";

const config: McpServerConfig = { type: "stdio", command: "fixture", isolation: "workspace" };
const connectOptions = { workingDirectory: "C:/fixture-workspace" };

interface AdapterState {
  closeCalls: number;
  connects: number;
}

/** 每个 adapter 的 close 行为按调用次序给出：true 成功，Error 失败；超出部分一律成功。 */
function createFixture(closeScripts: Array<Array<true | Error | Promise<void>>> = []) {
  const adapters: AdapterState[] = [];
  const pool = createMcpConnectionPool({
    idleGraceMs: 0,
    createAdapter: () => {
      const index = adapters.length;
      const state: AdapterState = { closeCalls: 0, connects: 0 };
      adapters.push(state);
      return {
        close: async () => {
          const step = closeScripts[index]?.[state.closeCalls++];
          if (step instanceof Error) throw step;
          if (step instanceof Promise) await step;
        },
        connectServer: async () => {
          state.connects++;
          return { status: "connected" };
        },
        listTools: async () => [],
        status: async () => ({ fixture: { status: "connected" } }),
      } as unknown as McpPort;
    },
  });
  return { adapters, pool };
}

/** 让首个共享连接经空闲回收失败：关闭失败后记录保留、控制器已中止。 */
async function leaveFailedClosedEntry(pool: ReturnType<typeof createFixture>["pool"]) {
  const first = pool.acquireLease();
  await first.connectServer("fixture", config, connectOptions);
  await first.disconnectServer("fixture");
  // 空闲宽限为 0，disconnect 之后 closeEntry 在后台执行；等它真实结算。
  await new Promise((resolve) => setTimeout(resolve, 20));
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("关闭失败后再次获取先重试关闭，再创建新连接", async () => {
  const { adapters, pool } = createFixture([[new Error("taskkill failed pid=42")]]);
  await leaveFailedClosedEntry(pool);
  assert.equal(pool.stats().activeConnections, 1, "失败的关闭应保留记录供重试");

  const second = pool.acquireLease();
  const status = await second.connectServer("fixture", config, connectOptions);

  assert.equal(status.status, "connected");
  assert.equal(adapters.length, 2);
  assert.equal(adapters[0]?.closeCalls, 2, "旧连接应被重试关闭一次");
  assert.equal(adapters[1]?.connects, 1);
  assert.equal(pool.stats().activeConnections, 1);
  await pool.close();
});

test("重试关闭仍失败时错误带真实原因，不创建新连接并保留记录", async () => {
  const failure = new Error("taskkill failed pid=42 attempts=3 status=timeout");
  const { adapters, pool } = createFixture([[failure, failure]]);
  await leaveFailedClosedEntry(pool);

  const second = pool.acquireLease();
  await assert.rejects(
    second.connectServer("fixture", config, connectOptions),
    /MCP 物理连接关闭失败.*taskkill failed pid=42 attempts=3 status=timeout/,
  );

  assert.equal(adapters.length, 1, "关闭未完成时不能创建第二个物理连接");
  assert.equal(pool.stats().activeConnections, 1);

  // 之后关闭成功，再次获取即可恢复。
  const third = pool.acquireLease();
  assert.equal((await third.connectServer("fixture", config, connectOptions)).status, "connected");
  assert.equal(adapters.length, 2);
  await pool.close();
});

test("并发获取共享同一次关闭重试，只创建一个新连接", async () => {
  const { adapters, pool } = createFixture([[new Error("taskkill failed pid=42")]]);
  await leaveFailedClosedEntry(pool);

  const second = pool.acquireLease();
  const third = pool.acquireLease();
  const [secondStatus, thirdStatus] = await Promise.all([
    second.connectServer("fixture", config, connectOptions),
    third.connectServer("fixture", config, connectOptions),
  ]);

  assert.equal(secondStatus.status, "connected");
  assert.equal(thirdStatus.status, "connected");
  assert.equal(adapters.length, 2);
  assert.equal(adapters[0]?.closeCalls, 2, "并发获取只能触发一次重试");
  assert.equal(adapters[1]?.connects, 1);
  await pool.close();
});

test("等待关闭重试期间租约被关闭，不会创建新连接", async () => {
  const gate = deferred();
  const { adapters, pool } = createFixture([[new Error("taskkill failed pid=42"), gate.promise]]);
  await leaveFailedClosedEntry(pool);

  const second = pool.acquireLease();
  const pending = second.connectServer("fixture", config, connectOptions);
  const assertion = assert.rejects(pending, /MCP 会话租约已关闭/);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await second.close();
  await assertion;
  gate.resolve();
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(adapters.length, 1);
  await pool.close();
});
