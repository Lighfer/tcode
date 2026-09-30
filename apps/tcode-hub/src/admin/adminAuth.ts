import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_SESSIONS = 32;
const FAILURE_WINDOW_MS = 60_000;
const MAX_FAILURES_PER_WINDOW = 10;
const DEFAULT_FAILURE_DELAY_MS = 400;

type LoginOutcome =
  | { kind: "ok"; sessionId: string; expiresAt: number }
  | { kind: "rejected" }
  | { kind: "throttled"; retryAfterSeconds: number };

const digestOf = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * 管理令牌校验与会话表。会话只保存在进程内存中（唯一所有者），Hub 重启即失效。
 * 令牌比较先各自取 SHA-256 再做定长比较，耗时与令牌内容无关。
 */
export class AdminAuth {
  private readonly tokenDigest: Buffer;
  /** 会话标识 → 过期时间。Map 保持插入顺序，且所有会话有效期相同，因此最前面的总是最早过期的。 */
  private readonly sessions = new Map<string, number>();
  private failureTimes: number[] = [];

  constructor(
    token: string,
    private readonly failureDelayMs: number = DEFAULT_FAILURE_DELAY_MS,
  ) {
    this.tokenDigest = digestOf(token);
  }

  matchesToken(candidate: string): boolean {
    return timingSafeEqual(digestOf(candidate), this.tokenDigest);
  }

  /**
   * 失败次数在延迟之前就登记，并发的猜测同样受窗口内次数限制；
   * 达到上限后连正确的令牌也会被拒绝，直到最早的失败滑出窗口。
   */
  async login(candidate: string): Promise<LoginOutcome> {
    const now = Date.now();
    this.failureTimes = this.failureTimes.filter((time) => now - time < FAILURE_WINDOW_MS);
    if (this.failureTimes.length >= MAX_FAILURES_PER_WINDOW) {
      const retryAt = this.failureTimes[0]! + FAILURE_WINDOW_MS;
      return {
        kind: "throttled",
        retryAfterSeconds: Math.max(1, Math.ceil((retryAt - now) / 1000)),
      };
    }
    if (!this.matchesToken(candidate)) {
      this.failureTimes.push(now);
      if (this.failureDelayMs > 0) await sleep(this.failureDelayMs);
      return { kind: "rejected" };
    }
    return { kind: "ok", ...this.createSession(now) };
  }

  hasSession(sessionId: string): boolean {
    const expiresAt = this.sessions.get(sessionId);
    if (expiresAt === undefined) return false;
    if (expiresAt <= Date.now()) {
      this.sessions.delete(sessionId);
      return false;
    }
    return true;
  }

  revoke(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  private createSession(now: number): { sessionId: string; expiresAt: number } {
    for (const [id, expiresAt] of this.sessions) {
      if (expiresAt > now) break;
      this.sessions.delete(id);
    }
    while (this.sessions.size >= MAX_SESSIONS) {
      this.sessions.delete(this.sessions.keys().next().value!);
    }
    const sessionId = randomBytes(32).toString("base64url");
    const expiresAt = now + ADMIN_SESSION_TTL_MS;
    this.sessions.set(sessionId, expiresAt);
    return { sessionId, expiresAt };
  }
}
