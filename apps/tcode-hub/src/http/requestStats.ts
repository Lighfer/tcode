import type { MiddlewareHandler } from "hono";
import { logInfo } from "../logger.js";

/**
 * 终端按固定间隔发起的高频请求：健康检查、控制同步长轮询与用量上报。
 * 300 台终端每天产生 260 万行以上的访问日志，成功时只计数，由运行状态行汇总。
 */
const HIGH_FREQUENCY_ROUTES: ReadonlyMap<string, HighFrequencyRoute> = new Map([
  ["GET /healthz", "health"],
  ["POST /api/v1/client/control/sync", "controlSync"],
  ["POST /api/v1/client/usage", "usageUpload"],
]);

type HighFrequencyRoute = "health" | "controlSync" | "usageUpload";

export interface RouteCounts {
  /** 2xx 响应数。 */
  ok: number;
  /** 非 2xx 响应数（含 3xx）。 */
  failed: number;
}

export interface RequestWindow {
  health: RouteCounts;
  controlSync: RouteCounts;
  usageUpload: RouteCounts;
  /** 不属于上面三类的请求数，这些请求仍逐条写访问日志。 */
  other: number;
}

function emptyWindow(): RequestWindow {
  return {
    health: { ok: 0, failed: 0 },
    controlSync: { ok: 0, failed: 0 },
    usageUpload: { ok: 0, failed: 0 },
    other: 0,
  };
}

/** 一个统计窗口内的请求计数。只在事件循环线程内读写，不需要加锁。 */
export class RequestStats {
  private window = emptyWindow();

  /**
   * 记录一个已完成的请求，返回是否还需要逐条写访问日志。
   * 高频请求 2xx 只计数、返回 false；客户端写接口的 429 与 503 拒绝同样只计数；
   * 其余请求与高频请求的其他非 2xx 响应返回 true。
   */
  record(method: string, path: string, status: number): boolean {
    const route = HIGH_FREQUENCY_ROUTES.get(`${method} ${path}`);
    if (route === undefined) {
      this.window.other += 1;
      return true;
    }
    if (status >= 200 && status < 300) {
      this.window[route].ok += 1;
      return false;
    }
    this.window[route].failed += 1;
    // 客户端写接口上的 429（限速）与 503（终端数量上限）只由保护逻辑产生；异常客户端可能每秒重试几十次，
    // 逐条记录会冲掉其他日志，因此只计数，由保护逻辑按来源合并写警告（见 hub.spec.md「性能与资源预算」）。
    if (route !== "health" && (status === 429 || status === 503)) return false;
    return true;
  }

  /** 取出当前窗口的计数并清零，下一个窗口重新开始。 */
  drain(): RequestWindow {
    const drained = this.window;
    this.window = emptyWindow();
    return drained;
  }
}

/**
 * 访问日志中间件：记录方法、路径（不含查询串，避免带签名的下载地址进入日志）、状态码与耗时；
 * 高频请求成功时只计入统计，不写日志。
 */
export function createAccessLog(stats: RequestStats): MiddlewareHandler {
  return async (c, next) => {
    const startedAt = Date.now();
    await next();
    const path = new URL(c.req.url).pathname;
    if (!stats.record(c.req.method, path, c.res.status)) return;
    logInfo(`${c.req.method} ${path} -> ${c.res.status} (${Date.now() - startedAt}ms)`);
  };
}
