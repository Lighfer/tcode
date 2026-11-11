import type { HttpBindings } from "@hono/node-server";
import type { MiddlewareHandler } from "hono";
import { logWarnThrottled } from "../logger.js";
import type { TerminalCapacityError } from "../store/terminals.js";
import { errorEnvelope } from "./envelope.js";

/** 取不到连接地址的请求共用的键。 */
const UNKNOWN_PEER = "unknown";
/** 内存中最多保留的来源数量。 */
const DEFAULT_MAX_KEYS = 10_000;
/** 同一来源或同一原因的警告最短间隔，期间只计数。 */
const WARNING_INTERVAL_MS = 60_000;
/** 令牌以千分之一个为单位计数，用整数运算避免浮点累积误差。 */
const MILLI = 1000;

/** 与终端 IP 展示一致：只相信 HTTP 连接的来源，IPv4 映射的 IPv6 地址归一为 IPv4。 */
export function normalizePeerAddress(address: string | null | undefined): string {
  if (!address) return UNKNOWN_PEER;
  return address.replace(/^::ffff:/u, "");
}

type RateDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

interface ClientRateLimiterOptions {
  /** 每秒补充的令牌数，必须是正整数。 */
  readonly ratePerSecond: number;
  /** 桶容量，即允许的瞬时突发请求数，必须是正整数。 */
  readonly burst: number;
  readonly maxKeys?: number;
  /** 时钟（毫秒），仅测试注入。 */
  readonly now?: () => number;
}

interface Bucket {
  /** 当前令牌数，单位为千分之一个令牌。 */
  milliTokens: number;
  updatedAt: number;
}

/**
 * 按来源地址限速的令牌桶。只在事件循环线程内读写，不需要加锁；状态只在内存中，进程重启后各桶回满。
 * Map 的插入顺序即最近使用顺序：每次访问先删除再插入，因此第一个键总是最久未访问的来源。
 */
export class ClientRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;
  private readonly clock: () => number;

  constructor(private readonly options: ClientRateLimiterOptions) {
    this.maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;
    this.clock = options.now ?? Date.now;
  }

  get ratePerSecond(): number {
    return this.options.ratePerSecond;
  }

  get burst(): number {
    return this.options.burst;
  }

  /** 当前保留的来源数量。 */
  get size(): number {
    return this.buckets.size;
  }

  now(): number {
    return this.clock();
  }

  /** 为来源取一个令牌；被拒绝的请求不消耗令牌。 */
  take(key: string): RateDecision {
    const now = this.clock();
    const existing = this.buckets.get(key);
    let milliTokens: number;
    if (existing) {
      milliTokens = this.refilled(existing, now);
      this.buckets.delete(key);
    } else {
      this.makeRoom(now);
      milliTokens = this.options.burst * MILLI;
    }
    const allowed = milliTokens >= MILLI;
    this.buckets.set(key, {
      milliTokens: allowed ? milliTokens - MILLI : milliTokens,
      updatedAt: now,
    });
    if (allowed) return { allowed: true };
    const missing = MILLI - milliTokens;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(missing / (this.options.ratePerSecond * MILLI))),
    };
  }

  private refilled(bucket: Bucket, now: number): number {
    const elapsedMs = Math.max(0, now - bucket.updatedAt);
    return Math.min(
      this.options.burst * MILLI,
      bucket.milliTokens + elapsedMs * this.options.ratePerSecond,
    );
  }

  /** 来源数量达到上限时先清理已回满的桶（等同没有记录），仍不够再淘汰最久未访问的来源。 */
  private makeRoom(now: number): void {
    if (this.buckets.size < this.maxKeys) return;
    for (const [key, bucket] of this.buckets) {
      if (this.refilled(bucket, now) >= this.options.burst * MILLI) this.buckets.delete(key);
    }
    if (this.buckets.size < this.maxKeys) return;
    const oldest = this.buckets.keys().next().value;
    if (oldest !== undefined) this.buckets.delete(oldest);
  }
}

/**
 * 控制同步与用量上报的限速中间件：超限时直接返回 429，不读取请求体，也不写库。
 * 客户端把任何非 2xx 当作失败并按自己的间隔重试，所以限速只造成延迟。
 */
export function createClientRateLimit(limiter: ClientRateLimiter): MiddlewareHandler {
  return async (c, next) => {
    const peer = normalizePeerAddress(
      (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket.remoteAddress,
    );
    const decision = limiter.take(peer);
    if (!decision.allowed) {
      logWarnThrottled(
        `client-rate-limit:${peer}`,
        `客户端写接口限速：来源 ${peer} 的请求超出每秒 ${limiter.ratePerSecond} 次（突发容量 ${limiter.burst}），已返回 429`,
        WARNING_INTERVAL_MS,
        limiter.now(),
      );
      c.header("Retry-After", String(decision.retryAfterSeconds));
      return c.json(errorEnvelope(429, "请求过于频繁，请稍后重试"), 429);
    }
    await next();
  };
}

/** 终端数量达到上限而拒绝登记：返回 503 的同时写一条按上限值合并的警告。 */
export function logTerminalCapacityRejection(error: TerminalCapacityError): void {
  logWarnThrottled(`terminal-capacity:${error.limit}`, error.message, WARNING_INTERVAL_MS);
}
