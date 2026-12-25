import { randomUUID } from "node:crypto";
import type { Context } from "hono";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;

// Hono 的 Context 在中间件与 onError 之间可能被重新包装；按底层 Request 对象保留同一 ID，
// 保证响应头 x-request-id 与错误信封 logid 始终一致。
const requestIds = new WeakMap<Request, string>();

/** 读取合法的 x-request-id；缺失或非法时生成新的随机 UUID 并在本次请求内复用。 */
export function resolveShareRequestId(c: Context): string {
  const existing = requestIds.get(c.req.raw);
  if (existing) return existing;
  const incoming = c.req.header("x-request-id")?.trim();
  const requestId = incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  requestIds.set(c.req.raw, requestId);
  return requestId;
}
