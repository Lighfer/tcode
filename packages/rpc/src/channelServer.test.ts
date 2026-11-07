import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ChannelClient } from "./channelClient.js";
import { ChannelServer, type ChannelServerListenError } from "./channelServer.js";
import type { IServerChannel } from "./channels.shared.js";
import { Emitter, Event } from "./foundation.js";
import { createQueuePair } from "./protocol.js";

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 轮询等待条件成立；期限内没有成立时抛出带描述的错误，避免用固定延时猜测异步完成。 */
async function waitUntil(
  description: string,
  condition: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`等待超时(${timeoutMs}ms): ${description}`);
    }
    await wait(5);
  }
}

/** 给迟到的未捕获异常留出出现的时间；只用于“不应发生”的反向断言。 */
const SETTLE_MS = 40;

/** 订阅阶段按身份校验同步抛错的服务端 channel，模拟远端身份校验失败。 */
class GuardedChannel implements IServerChannel {
  readonly changed = new Emitter<string>();

  call<T>(_ctx: string, command: string): Promise<T> {
    if (command === "ping") return Promise.resolve("pong" as T);
    throw new Error(`未知命令: ${command}`);
  }

  listen<T>(_ctx: string, event: string, arg?: { workspaceIdentity?: string }): Event<T> {
    if (event === "onDynamicFrame") {
      throw new Error(`任务身份不属于当前远端连接: workspaceIdentity=${arg?.workspaceIdentity}`);
    }
    return this.changed.event as unknown as Event<T>;
  }
}

describe("ChannelServer 事件订阅失败隔离", () => {
  const uncaught: unknown[] = [];
  const onUncaught = (error: unknown) => {
    uncaught.push(error);
  };

  afterEach(() => {
    process.removeListener("uncaughtException", onUncaught);
    uncaught.length = 0;
  });

  it("订阅同步抛错时只上报该订阅，不产生未捕获异常，其它请求仍可用", async () => {
    process.on("uncaughtException", onUncaught);
    const [clientProtocol, serverProtocol] = createQueuePair();
    const reported: ChannelServerListenError[] = [];
    const server = new ChannelServer(serverProtocol, "ctx", 1000, false, (info) =>
      reported.push(info),
    );
    const channel = new GuardedChannel();
    server.registerChannel("guarded", channel);
    const client = new ChannelClient(clientProtocol);
    await Event.toPromise(client.onDidInitialize);
    const remote = client.getChannel("guarded");

    const received: string[] = [];
    const subscription = remote.listen<string>("onDynamicFrame", {
      workspaceIdentity: "remote:wsl:default:/root/demo",
    })((value) => received.push(value));
    await waitUntil("失败的订阅被上报", () => reported.length > 0);
    await wait(SETTLE_MS);

    assert.deepEqual(uncaught, [], "订阅失败不能逃逸成进程级未捕获异常");
    assert.equal(reported.length, 1);
    const report = reported[0];
    assert.ok(report, "应上报一次订阅失败");
    assert.equal(report.channelName, "guarded");
    assert.equal(report.eventName, "onDynamicFrame");
    assert.match(
      String((report.error as Error).message),
      /workspaceIdentity=remote:wsl:default:\/root\/demo/,
    );
    assert.deepEqual(received, [] as string[]);

    // 同一连接上的调用和正常订阅不受影响。订阅在服务端建立前触发的事件不会送达，
    // 所以反复触发直到收到为止。
    assert.equal(await remote.call<string>("ping"), "pong");
    const healthyReceived: string[] = [];
    const healthy = remote.listen<string>("onOtherEvent")((value) => healthyReceived.push(value));
    await waitUntil("正常订阅收到事件", () => {
      channel.changed.fire("事件");
      return healthyReceived.length > 0;
    });
    assert.equal(healthyReceived[0], "事件");
    assert.deepEqual(uncaught, []);

    healthy.dispose();
    subscription.dispose();
    client.dispose();
    server.dispose();
  });

  it("未提供回调时写 console.error，失败不被静默吞掉", async () => {
    process.on("uncaughtException", onUncaught);
    const originalConsoleError = console.error;
    const logged: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      const [clientProtocol, serverProtocol] = createQueuePair();
      const server = new ChannelServer(serverProtocol, "ctx");
      server.registerChannel("guarded", new GuardedChannel());
      const client = new ChannelClient(clientProtocol);
      await Event.toPromise(client.onDidInitialize);

      const subscription = client
        .getChannel("guarded")
        .listen<string>("onDynamicFrame", { workspaceIdentity: "x" })(() => undefined);
      await waitUntil("console.error 被调用", () => logged.length > 0);
      await wait(SETTLE_MS);

      assert.deepEqual(uncaught, []);
      assert.equal(logged.length, 1);
      const entry = logged[0];
      assert.ok(entry, "应写一条 console.error");
      assert.match(String(entry[0]), /channel=guarded, event=onDynamicFrame/);
      assert.match((entry[1] as Error).message, /任务身份不属于当前远端连接/);

      subscription.dispose();
      client.dispose();
      server.dispose();
    } finally {
      console.error = originalConsoleError;
    }
  });

  it("上报回调自身抛错时回退到 console.error，且不影响服务端", async () => {
    process.on("uncaughtException", onUncaught);
    const originalConsoleError = console.error;
    const logged: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      const [clientProtocol, serverProtocol] = createQueuePair();
      const server = new ChannelServer(serverProtocol, "ctx", 1000, false, () => {
        throw new Error("日志后端不可用");
      });
      server.registerChannel("guarded", new GuardedChannel());
      const client = new ChannelClient(clientProtocol);
      await Event.toPromise(client.onDidInitialize);

      const subscription = client
        .getChannel("guarded")
        .listen<string>("onDynamicFrame", { workspaceIdentity: "x" })(() => undefined);
      await waitUntil("回调失败后的两条 console.error", () => logged.length >= 2);
      await wait(SETTLE_MS);

      assert.deepEqual(uncaught, []);
      assert.equal(logged.length, 2);
      assert.match(String(logged[0]?.[0]), /回调自身抛出异常/);
      assert.match(String(logged[1]?.[0]), /RPC 事件订阅失败/);

      subscription.dispose();
      client.dispose();
      server.dispose();
    } finally {
      console.error = originalConsoleError;
    }
  });
});
