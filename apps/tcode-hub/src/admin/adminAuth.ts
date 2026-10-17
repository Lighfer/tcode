import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { HubDatabase } from "../store/database.js";

export const ADMIN_SESSION_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const FAILURE_WINDOW_MS = 60_000;
const MAX_FAILURES_PER_WINDOW = 10;
const DEFAULT_FAILURE_DELAY_MS = 400;

type LoginOutcome =
  | { kind: "ok"; sessionId: string; expiresAt: null }
  | { kind: "rejected" }
  | { kind: "throttled"; retryAfterSeconds: number };

const digestOf = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * 管理令牌校验与长期会话。数据库保存摘要，正常重启不要求重新登录。
 * 令牌比较先各自取 SHA-256 再做定长比较，耗时与令牌内容无关。
 */
export class AdminAuth {
  private readonly tokenDigest: Buffer;
  private readonly sessions = new Set<string>();
  private failureTimes: number[] = [];

  constructor(
    token: string,
    private readonly failureDelayMs: number = DEFAULT_FAILURE_DELAY_MS,
    private readonly db?: HubDatabase,
  ) {
    this.tokenDigest = digestOf(token);
    // 令牌轮换撤销旧会话；会话不能因新令牌上线继续获得管理权限。
    db?.prepare("DELETE FROM admin_sessions WHERE token_digest <> ?").run(
      this.tokenDigest.toString("hex"),
    );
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
    const digest = digestOf(sessionId).toString("hex");
    return this.db
      ? Boolean(
          this.db
            .prepare("SELECT 1 FROM admin_sessions WHERE session_digest = ? AND token_digest = ?")
            .get(digest, this.tokenDigest.toString("hex")),
        )
      : this.sessions.has(digest);
  }

  revoke(sessionId: string): void {
    const digest = digestOf(sessionId).toString("hex");
    if (this.db) this.db.prepare("DELETE FROM admin_sessions WHERE session_digest = ?").run(digest);
    this.sessions.delete(digest);
  }

  private createSession(now: number): { sessionId: string; expiresAt: null } {
    const sessionId = randomBytes(32).toString("base64url");
    const digest = digestOf(sessionId).toString("hex");
    if (this.db)
      this.db
        .prepare(
          "INSERT INTO admin_sessions(session_digest, token_digest, created_at) VALUES (?, ?, ?)",
        )
        .run(digest, this.tokenDigest.toString("hex"), now);
    else this.sessions.add(digest);
    return { sessionId, expiresAt: null };
  }
}
