import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock, type Mock } from "node:test";
import { RequestStats } from "../src/http/requestStats.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { terminalFixture } from "./terminalFixtures.js";
import { usageEvent } from "./usageFixtures.js";

const CONTROL_PATH = "/api/v1/client/control/sync";
const USAGE_PATH = "/api/v1/client/usage";

interface Fixture {
  testHub: TestHub;
  stats: RequestStats;
  clock: { now: number };
  log: Mock<typeof console.log>;
  warn: Mock<typeof console.warn>;
}

async function createFixture(env: Record<string, string>): Promise<Fixture> {
  const stats = new RequestStats();
  const clock = { now: 1_000_000 };
  const testHub = await createTestHub(env, {
    requestStats: stats,
    clientRateLimitNow: () => clock.now,
  });
  return {
    testHub,
    stats,
    clock,
    log: mock.method(console, "log", () => {}),
    warn: mock.method(console, "warn", () => {}),
  };
}

async function disposeFixture(fixture: Fixture): Promise<void> {
  fixture.log.mock.restore();
  fixture.warn.mock.restore();
  fixture.testHub.hub.control.dispose();
  await fixture.testHub.dispose();
}

/** 模拟 Node HTTP 连接的来源地址；控制同步与用量上报只相信它，不相信请求头。 */
function fromAddress(address: string) {
  return { incoming: { socket: { remoteAddress: address } } };
}

function post(testHub: TestHub, path: string, body: unknown, address: string, headers = {}) {
  return testHub.app.request(
    `http://hub.test${path}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    fromAddress(address),
  );
}

const controlBody = (index: number) => ({
  terminal: terminalFixture(index),
  acknowledgedMessageIds: [],
  waitMs: 0,
});
const usageBody = (index: number) => ({
  terminal: terminalFixture(index),
  events: [usageEvent(index)],
});

describe("客户端写接口：按来源限速", () => {
  let fixture: Fixture;

  beforeEach(async () => {
    // 每秒补充 1 个令牌、桶容量 2：便于用少量请求耗尽并精确推进时间。
    fixture = await createFixture({
      HUB_CLIENT_RATE_PER_SECOND: "1",
      HUB_CLIENT_RATE_BURST: "2",
    });
  });

  afterEach(async () => {
    await disposeFixture(fixture);
  });

  const accessLines = () =>
    fixture.log.mock.calls
      .map((call) => String(call.arguments[0]))
      .filter((line) => /->/u.test(line));

  it("突发容量内放行，超出后返回 429、Retry-After 与错误信封，并且不登记终端", async () => {
    const { testHub } = fixture;

    const first = await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.1");
    const second = await post(testHub, CONTROL_PATH, controlBody(2), "10.1.0.1");
    const third = await post(testHub, CONTROL_PATH, controlBody(3), "10.1.0.1");

    assert.deepEqual([first.status, second.status, third.status], [200, 200, 429]);
    assert.equal(third.headers.get("retry-after"), "1");
    assert.deepEqual(await third.json(), {
      code: 429,
      success: false,
      msg: "请求过于频繁，请稍后重试",
    });
    assert.deepEqual(testHub.hub.terminals.ids(), [terminalFixture(1).id, terminalFixture(2).id]);
  });

  it("限速发生在读取请求体之前：超限时即使请求体不是合法 JSON 也返回 429", async () => {
    const { testHub } = fixture;
    await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.2");
    await post(testHub, CONTROL_PATH, controlBody(2), "10.1.0.2");

    const control = await post(testHub, CONTROL_PATH, "{不是 JSON", "10.1.0.2");
    const usage = await post(testHub, USAGE_PATH, "{不是 JSON", "10.1.0.2");

    assert.deepEqual([control.status, usage.status], [429, 429]);
  });

  it("控制同步与用量上报共用同一来源的桶", async () => {
    const { testHub } = fixture;

    const control = await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.3");
    const usage = await post(testHub, USAGE_PATH, usageBody(1), "10.1.0.3");
    const rejected = await post(testHub, USAGE_PATH, usageBody(1), "10.1.0.3");

    assert.deepEqual([control.status, usage.status, rejected.status], [200, 200, 429]);
  });

  it("不同来源互不影响；IPv4 映射的 IPv6 地址与 IPv4 属于同一来源；转发头不改变来源", async () => {
    const { testHub } = fixture;
    await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.4");
    await post(testHub, CONTROL_PATH, controlBody(1), "::ffff:10.1.0.4");

    const sameSource = await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.4", {
      "x-forwarded-for": "10.9.9.9",
    });
    const otherSource = await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.5", {
      "x-forwarded-for": "10.1.0.4",
    });

    assert.equal(sameSource.status, 429, "伪造转发头不能换到一只新桶");
    assert.equal(otherSource.status, 200, "转发头指向被限速的地址也不连累真实来源");
  });

  it("令牌按每秒补充，补充后恢复放行", async () => {
    const { testHub, clock } = fixture;
    await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.6");
    await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.6");
    assert.equal((await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.6")).status, 429);

    clock.now += 1000;

    assert.equal((await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.6")).status, 200);
    assert.equal((await post(testHub, CONTROL_PATH, controlBody(1), "10.1.0.6")).status, 429);
  });

  it("健康检查与其他方法的请求不受限速影响", async () => {
    const { testHub } = fixture;
    for (let index = 0; index < 10; index += 1) {
      const response = await testHub.app.request(
        "http://hub.test/healthz",
        undefined,
        fromAddress("10.1.0.7"),
      );
      assert.equal(response.status, 200);
    }

    // 没有注册 GET 路由，仍应得到 404 而不是 429：限速只作用于 POST。
    for (let index = 0; index < 5; index += 1) {
      const response = await testHub.app.request(
        `http://hub.test${CONTROL_PATH}`,
        undefined,
        fromAddress("10.1.0.7"),
      );
      assert.equal(response.status, 404);
    }
  });

  it("被限速的请求不逐条写访问日志，只计数，并按来源合并警告", async () => {
    const { testHub, clock, stats, warn } = fixture;
    const address = "10.1.0.77";
    await post(testHub, CONTROL_PATH, controlBody(1), address);
    await post(testHub, CONTROL_PATH, controlBody(1), address);

    for (let index = 0; index < 5; index += 1) {
      assert.equal((await post(testHub, CONTROL_PATH, controlBody(1), address)).status, 429);
    }

    assert.deepEqual(accessLines(), []);
    assert.deepEqual(stats.drain().controlSync, { ok: 2, failed: 5 });
    assert.equal(warn.mock.calls.length, 1, "同一来源 60 秒内只写一条警告");
    const first = String(warn.mock.calls[0]!.arguments[0]);
    assert.match(
      first,
      /客户端写接口限速：来源 10\.1\.0\.77 的请求超出每秒 1 次（突发容量 2），已返回 429$/u,
    );

    clock.now += 61_000;
    await post(testHub, CONTROL_PATH, controlBody(1), address);
    await post(testHub, CONTROL_PATH, controlBody(1), address);
    assert.equal((await post(testHub, CONTROL_PATH, controlBody(1), address)).status, 429);

    assert.equal(warn.mock.calls.length, 2);
    assert.match(
      String(warn.mock.calls[1]!.arguments[0]),
      /已返回 429（上一时段另有 4 条相同警告被合并）$/u,
    );
  });
});

describe("客户端写接口：关闭限速", () => {
  it("速率设为 0 时不限速，且不影响请求处理", async () => {
    const fixture = await createFixture({ HUB_CLIENT_RATE_PER_SECOND: "0" });
    try {
      for (let index = 1; index <= 30; index += 1) {
        const response = await post(fixture.testHub, CONTROL_PATH, controlBody(1), "10.1.1.1");
        assert.equal(response.status, 200, `第 ${index} 次`);
      }
    } finally {
      await disposeFixture(fixture);
    }
  });
});

describe("客户端写接口：终端登记总数上限", () => {
  // 每个用例使用不同的上限值：拒绝警告按上限值合并，且合并状态在同一进程内共享，
  // 不同的上限值让各用例的警告互不抑制。
  it("控制同步：新终端被拒绝返回 503，已登记终端不受影响", async () => {
    const fixture = await createFixture({
      HUB_CLIENT_RATE_PER_SECOND: "0",
      HUB_MAX_TERMINALS: "2",
    });
    try {
      const { testHub } = fixture;
      await post(testHub, CONTROL_PATH, controlBody(1), "10.2.0.1");
      await post(testHub, CONTROL_PATH, controlBody(2), "10.2.0.1");

      const rejected = await post(testHub, CONTROL_PATH, controlBody(3), "10.2.0.1");
      const existing = await post(testHub, CONTROL_PATH, controlBody(1), "10.2.0.1");

      assert.equal(rejected.status, 503);
      const envelope = (await rejected.json()) as { code: number; success: boolean; msg: string };
      assert.equal(envelope.code, 503);
      assert.equal(envelope.success, false);
      assert.match(envelope.msg, /上限 2（当前 2）/u);
      assert.equal(existing.status, 200);
      assert.equal(testHub.hub.terminals.ids().length, 2);
    } finally {
      await disposeFixture(fixture);
    }
  });

  it("用量上报：新终端被拒绝返回 503，整批回滚不写入；已登记终端照常上报", async () => {
    const fixture = await createFixture({
      HUB_CLIENT_RATE_PER_SECOND: "0",
      HUB_MAX_TERMINALS: "3",
    });
    try {
      const { testHub } = fixture;
      for (const index of [1, 2, 3]) {
        assert.equal((await post(testHub, USAGE_PATH, usageBody(index), "10.2.0.2")).status, 200);
      }
      const usageRows = () =>
        (testHub.hub.db.prepare("SELECT COUNT(*) AS n FROM client_usage").get() as { n: number }).n;
      assert.equal(usageRows(), 3);

      const rejected = await post(testHub, USAGE_PATH, usageBody(4), "10.2.0.2");
      const existing = await post(
        testHub,
        USAGE_PATH,
        { terminal: terminalFixture(1), events: [usageEvent(100)] },
        "10.2.0.2",
      );

      assert.equal(rejected.status, 503);
      assert.match(((await rejected.json()) as { msg: string }).msg, /上限 3（当前 3）/u);
      assert.equal(existing.status, 200);
      assert.equal(usageRows(), 4, "被拒绝的批次没有写入任何用量");
      assert.equal(testHub.hub.terminals.ids().length, 3);
    } finally {
      await disposeFixture(fixture);
    }
  });

  it("清理离线终端后恢复登记", async () => {
    const fixture = await createFixture({
      HUB_CLIENT_RATE_PER_SECOND: "0",
      HUB_MAX_TERMINALS: "4",
    });
    try {
      const { testHub } = fixture;
      for (const index of [1, 2, 3, 4]) {
        await post(testHub, CONTROL_PATH, controlBody(index), "10.2.0.3");
      }
      assert.equal((await post(testHub, CONTROL_PATH, controlBody(5), "10.2.0.3")).status, 503);

      testHub.hub.db
        .prepare("UPDATE terminals SET last_seen_at = ? WHERE id = ?")
        .run(Date.now() - 86_400_000, terminalFixture(1).id);
      await testHub.hub.terminals.removeByIds([terminalFixture(1).id], false);

      assert.equal((await post(testHub, CONTROL_PATH, controlBody(5), "10.2.0.3")).status, 200);
    } finally {
      await disposeFixture(fixture);
    }
  });

  it("拒绝不逐条写访问日志，只计数，并按上限值合并警告", async () => {
    const fixture = await createFixture({
      HUB_CLIENT_RATE_PER_SECOND: "0",
      HUB_MAX_TERMINALS: "5",
    });
    try {
      const { testHub, stats, log, warn } = fixture;
      for (const index of [1, 2, 3, 4, 5]) {
        await post(testHub, CONTROL_PATH, controlBody(index), "10.2.0.4");
      }
      stats.drain();

      for (const index of [6, 7, 8]) {
        assert.equal(
          (await post(testHub, CONTROL_PATH, controlBody(index), "10.2.0.4")).status,
          503,
        );
      }
      assert.equal((await post(testHub, USAGE_PATH, usageBody(9), "10.2.0.4")).status, 503);

      const accessLines = log.mock.calls
        .map((call) => String(call.arguments[0]))
        .filter((line) => /->/u.test(line));
      assert.deepEqual(accessLines, []);
      assert.deepEqual(stats.drain(), {
        health: { ok: 0, failed: 0 },
        controlSync: { ok: 0, failed: 3 },
        usageUpload: { ok: 0, failed: 1 },
        other: 0,
      });
      assert.equal(warn.mock.calls.length, 1);
      assert.match(String(warn.mock.calls[0]!.arguments[0]), /终端登记数量已达上限 5（当前 5）/u);
    } finally {
      await disposeFixture(fixture);
    }
  });
});
