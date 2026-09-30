import { createTestHub, type TestHub } from "./helpers.js";

export const ADMIN_TOKEN = "unit-test-admin-token-0001";
export const HUB_ORIGIN = "http://hub.test";
export const SESSION_COOKIE_NAME = "hub_admin_session";
export const CSRF_HEADER = "x-hub-admin";

/** 启用管理台的测试 Hub；登录失败延迟默认关闭，避免拖慢用例。 */
export function createAdminTestHub(
  env: NodeJS.ProcessEnv = {},
  adminLoginFailureDelayMs = 0,
): Promise<TestHub> {
  return createTestHub({ HUB_ADMIN_TOKEN: ADMIN_TOKEN, ...env }, { adminLoginFailureDelayMs });
}

export interface Envelope<T = unknown> {
  code: number;
  success: boolean;
  msg: string;
  data: T;
}

export interface AdminResponse<T> {
  status: number;
  headers: Headers;
  body: Envelope<T>;
}

export interface AdminRequestOptions {
  json?: unknown;
  body?: Buffer | string;
  headers?: Record<string, string>;
  /** 默认携带 Bearer 令牌；传 null 表示不带任何凭据；传 { cookie } 使用会话 Cookie。 */
  credential?: { bearer: string } | { cookie: string } | null;
}

export async function callAdmin<T = unknown>(
  testHub: TestHub,
  method: string,
  path: string,
  options: AdminRequestOptions = {},
): Promise<AdminResponse<T>> {
  const headers = new Headers(options.headers);
  const credential =
    options.credential === undefined ? { bearer: ADMIN_TOKEN } : options.credential;
  if (credential && "bearer" in credential)
    headers.set("authorization", `Bearer ${credential.bearer}`);
  if (credential && "cookie" in credential) headers.set("cookie", credential.cookie);

  let body: string | Uint8Array | undefined;
  if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    headers.set("content-type", "application/json");
  } else if (options.body !== undefined) {
    body = typeof options.body === "string" ? options.body : new Uint8Array(options.body);
  }

  const response = await testHub.app.request(`${HUB_ORIGIN}/admin/api${path}`, {
    method,
    headers,
    body,
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: (text ? JSON.parse(text) : undefined) as Envelope<T>,
  };
}

/** 用令牌登录并返回可直接放进 Cookie 请求头的「名称=值」。 */
export async function loginForCookie(testHub: TestHub): Promise<string> {
  const response = await testHub.app.request(`${HUB_ORIGIN}/admin/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: ADMIN_TOKEN }),
  });
  const setCookie = response.headers.get("set-cookie") ?? "";
  const pair = setCookie.split(";")[0] ?? "";
  if (!pair.startsWith(`${SESSION_COOKIE_NAME}=`))
    throw new Error(`登录未返回会话 Cookie: ${setCookie}`);
  return pair;
}
