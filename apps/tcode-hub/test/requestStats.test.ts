import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock, type Mock } from "node:test";
import { RequestStats } from "../src/http/requestStats.js";
import { createTestHub, type TestHub } from "./helpers.js";
import { terminalFixture } from "./terminalFixtures.js";
import { usageEvent } from "./usageFixtures.js";

const HEALTH = ["GET", "/healthz"] as const;
const CONTROL = ["POST", "/api/v1/client/control/sync"] as const;
const USAGE = ["POST", "/api/v1/client/usage"] as const;

describe("请求统计", () => {
  it("三类高频请求 2xx 时只计数，不要求逐条记录日志", () => {
    const stats = new RequestStats();

    assert.equal(stats.record(...HEALTH, 200), false);
    assert.equal(stats.record(...CONTROL, 200), false);
    assert.equal(stats.record(...USAGE, 200), false);

    assert.deepEqual(stats.drain(), {
      health: { ok: 1, failed: 0 },
      controlSync: { ok: 1, failed: 0 },
      usageUpload: { ok: 1, failed: 0 },
      other: 0,
    });
  });

  it("高频请求的非 2xx 响应既计入失败数，也要求逐条记录", () => {
    const stats = new RequestStats();

    for (const status of [304, 400, 403, 413, 500]) {
      assert.equal(stats.record(...CONTROL, status), true, `控制同步 ${status}`);
    }
    assert.equal(stats.record(...USAGE, 400), true);
    assert.equal(stats.record(...HEALTH, 503), true);

    assert.deepEqual(stats.drain(), {
      health: { ok: 0, failed: 1 },
      controlSync: { ok: 0, failed: 5 },
      usageUpload: { ok: 0, failed: 1 },
      other: 0,
    });
  });

  it("控制同步与用量上报被限速（429）或因终端数量上限拒绝（503）时只计数，不逐条记录", () => {
    const stats = new RequestStats();

    for (const status of [429, 503]) {
      assert.equal(stats.record(...CONTROL, status), false, `控制同步 ${status}`);
      assert.equal(stats.record(...USAGE, status), false, `用量上报 ${status}`);
    }

    assert.deepEqual(stats.drain(), {
      health: { ok: 0, failed: 0 },
      controlSync: { ok: 0, failed: 2 },
      usageUpload: { ok: 0, failed: 2 },
      other: 0,
    });
  });

  it("其余请求（含方法或路径只差一点的请求）逐条记录并计入其他请求", () => {
    const stats = new RequestStats();
    const others: Array<[string, string, number]> = [
      ["GET", "/admin/api/overview", 200],
      ["GET", "/api/v1/client/control/sync", 405],
      ["POST", "/healthz", 404],
      ["GET", "/api/v1/client/usage", 404],
      ["GET", "/healthz/", 404],
      ["POST", "/api/v1/client/usage/", 404],
      ["GET", "/", 200],
    ];

    for (const [method, path, status] of others) {
      assert.equal(stats.record(method, path, status), true, `${method} ${path}`);
    }

    assert.deepEqual(stats.drain(), {
      health: { ok: 0, failed: 0 },
      controlSync: { ok: 0, failed: 0 },
      usageUpload: { ok: 0, failed: 0 },
      other: others.length,
    });
  });

  it("取出窗口后清零，下一个窗口重新计数", () => {
    const stats = new RequestStats();
    stats.record(...HEALTH, 200);
    stats.record("GET", "/other", 200);

    assert.equal(stats.drain().health.ok, 1);
    assert.deepEqual(stats.drain(), {
      health: { ok: 0, failed: 0 },
      controlSync: { ok: 0, failed: 0 },
      usageUpload: { ok: 0, failed: 0 },
      other: 0,
    });

    stats.record(...CONTROL, 200);
    assert.equal(stats.drain().controlSync.ok, 1);
  });
});

describe("访问日志", () => {
  let testHub: TestHub;
  let stats: RequestStats;
  let log: Mock<typeof console.log>;
  let warn: Mock<typeof console.warn>;

  beforeEach(async () => {
    stats = new RequestStats();
    testHub = await createTestHub({}, { requestStats: stats });
    log = mock.method(console, "log", () => {});
    warn = mock.method(console, "warn", () => {});
  });

  afterEach(async () => {
    log.mock.restore();
    warn.mock.restore();
    testHub.hub.control.dispose();
    await testHub.dispose();
  });

  const accessLines = () =>
    log.mock.calls.map((call) => String(call.arguments[0])).filter((line) => /->/u.test(line));
  const request = (method: string, path: string, body?: unknown) =>
    testHub.app.request(`http://hub.test${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it("成功的健康检查、控制同步与用量上报不写访问日志，只计数", async () => {
    const terminal = terminalFixture(1);
    const health = await request("GET", "/healthz");
    const control = await request("POST", "/api/v1/client/control/sync", {
      terminal,
      acknowledgedMessageIds: [],
      waitMs: 0,
    });
    const usage = await request("POST", "/api/v1/client/usage", {
      terminal,
      events: [usageEvent(1)],
    });

    assert.deepEqual([health.status, control.status, usage.status], [200, 200, 200]);
    assert.deepEqual(accessLines(), []);
    assert.deepEqual(stats.drain(), {
      health: { ok: 1, failed: 0 },
      controlSync: { ok: 1, failed: 0 },
      usageUpload: { ok: 1, failed: 0 },
      other: 0,
    });
  });

  it("高频请求失败时仍逐条记录，格式不变且不含查询串", async () => {
    const control = await request("POST", "/api/v1/client/control/sync", { terminal: {} });
    const usage = await request("POST", "/api/v1/client/usage", { events: [] });
    const other = await request("GET", "/no-such-path?signature=top-secret");

    assert.deepEqual([control.status, usage.status, other.status], [400, 400, 404]);
    const lines = accessLines();
    assert.equal(lines.length, 3);
    assert.match(lines[0]!, /\[信息\] POST \/api\/v1\/client\/control\/sync -> 400 \(\d+ms\)$/u);
    assert.match(lines[1]!, /\[信息\] POST \/api\/v1\/client\/usage -> 400 \(\d+ms\)$/u);
    assert.match(lines[2]!, /\[信息\] GET \/no-such-path -> 404 \(\d+ms\)$/u);
    assert.ok(lines.every((line) => !line.includes("top-secret")));
    assert.deepEqual(stats.drain(), {
      health: { ok: 0, failed: 0 },
      controlSync: { ok: 0, failed: 1 },
      usageUpload: { ok: 0, failed: 1 },
      other: 1,
    });
  });

  it("管理接口等其他请求照常逐条记录", async () => {
    const response = await request("GET", "/admin/api/overview");

    assert.ok(response.status >= 400);
    assert.equal(accessLines().length, 1);
    assert.match(accessLines()[0]!, /GET \/admin\/api\/overview -> \d{3} \(\d+ms\)$/u);
  });
});
