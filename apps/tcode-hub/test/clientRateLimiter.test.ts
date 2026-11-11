import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ClientRateLimiter, normalizePeerAddress } from "../src/http/clientRateLimit.js";

function createLimiter(options: { ratePerSecond: number; burst: number; maxKeys?: number }) {
  const clock = { now: 1_000_000 };
  const limiter = new ClientRateLimiter({ ...options, now: () => clock.now });
  return { limiter, clock };
}

describe("来源地址归一化", () => {
  it("IPv4 映射的 IPv6 地址归一为 IPv4，取不到地址时使用共用键", () => {
    assert.equal(normalizePeerAddress("::ffff:10.0.0.1"), "10.0.0.1");
    assert.equal(normalizePeerAddress("10.0.0.1"), "10.0.0.1");
    assert.equal(normalizePeerAddress("2001:db8::1"), "2001:db8::1");
    assert.equal(normalizePeerAddress(null), "unknown");
    assert.equal(normalizePeerAddress(undefined), "unknown");
  });
});

describe("客户端写接口令牌桶", () => {
  it("突发容量内的请求全部放行，超出后拒绝并给出至少 1 秒的重试等待", () => {
    const { limiter } = createLimiter({ ratePerSecond: 2, burst: 3 });

    for (let index = 0; index < 3; index += 1) {
      assert.deepEqual(limiter.take("10.0.0.1"), { allowed: true });
    }
    assert.deepEqual(limiter.take("10.0.0.1"), { allowed: false, retryAfterSeconds: 1 });
  });

  it("令牌按每秒速率补充，不超过桶容量", () => {
    const { limiter, clock } = createLimiter({ ratePerSecond: 2, burst: 3 });
    for (let index = 0; index < 3; index += 1) limiter.take("10.0.0.1");

    clock.now += 500;
    assert.deepEqual(limiter.take("10.0.0.1"), { allowed: true }, "半秒补充 1 个令牌");
    assert.equal(limiter.take("10.0.0.1").allowed, false);

    clock.now += 60_000;
    for (let index = 0; index < 3; index += 1) {
      assert.deepEqual(limiter.take("10.0.0.1"), { allowed: true }, `回满后第 ${index + 1} 个`);
    }
    assert.equal(limiter.take("10.0.0.1").allowed, false, "回满也只有 3 个令牌，不会累积");
  });

  it("被拒绝的请求不消耗令牌：等满一个令牌的时间后即可放行", () => {
    const { limiter, clock } = createLimiter({ ratePerSecond: 1, burst: 1 });
    limiter.take("10.0.0.1");

    assert.deepEqual(limiter.take("10.0.0.1"), { allowed: false, retryAfterSeconds: 1 });
    clock.now += 400;
    assert.deepEqual(limiter.take("10.0.0.1"), { allowed: false, retryAfterSeconds: 1 });
    clock.now += 600;
    assert.deepEqual(limiter.take("10.0.0.1"), { allowed: true });
  });

  it("不同来源地址各有独立的桶", () => {
    const { limiter } = createLimiter({ ratePerSecond: 1, burst: 1 });

    assert.equal(limiter.take("10.0.0.1").allowed, true);
    assert.equal(limiter.take("10.0.0.1").allowed, false);
    assert.equal(limiter.take("10.0.0.2").allowed, true);
  });

  it("桶数量达到上限时先清理已回满的桶", () => {
    const { limiter, clock } = createLimiter({ ratePerSecond: 1, burst: 2, maxKeys: 3 });
    for (const key of ["a", "b", "c"]) limiter.take(key);
    assert.equal(limiter.size, 3);

    clock.now += 10_000;
    limiter.take("d");

    assert.equal(limiter.size, 1, "a、b、c 已回满，等同没有记录，应被清理");
  });

  it("没有可清理的桶时淘汰最久未访问的来源，数量不超过上限", () => {
    const { limiter } = createLimiter({ ratePerSecond: 1, burst: 2, maxKeys: 3 });
    for (const key of ["a", "b", "c"]) {
      limiter.take(key);
      limiter.take(key);
    }
    // a 被再次访问后成为最近使用，最久未访问的变成 b。
    assert.equal(limiter.take("a").allowed, false);

    limiter.take("d");

    assert.equal(limiter.size, 3);
    assert.equal(limiter.take("a").allowed, false, "a 的桶仍被保留且仍是空的");
    assert.equal(limiter.take("b").allowed, true, "b 被淘汰，重新得到一只满桶");
  });
});
