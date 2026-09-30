import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { loadHubConfig } from "../src/config.js";
import {
  ADMIN_TOKEN,
  CSRF_HEADER,
  HUB_ORIGIN,
  SESSION_COOKIE_NAME,
  callAdmin,
  createAdminTestHub,
  loginForCookie,
} from "./adminFixtures.js";
import { createTestHub, type TestHub } from "./helpers.js";

const BASE_ENV = { HUB_DATA_DIR: "data" };
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

describe("管理台环境变量", () => {
  it("未设置或仅含空白时关闭管理台", () => {
    assert.equal(loadHubConfig(BASE_ENV).admin.token, null);
    assert.equal(loadHubConfig({ ...BASE_ENV, HUB_ADMIN_TOKEN: "   " }).admin.token, null);
  });

  it("令牌去除首尾空白后保存，且至少 16 个字符", () => {
    const padded = loadHubConfig({ ...BASE_ENV, HUB_ADMIN_TOKEN: `  ${ADMIN_TOKEN}\n` });
    assert.equal(padded.admin.token, ADMIN_TOKEN);
    assert.throws(
      () => loadHubConfig({ ...BASE_ENV, HUB_ADMIN_TOKEN: "short-token" }),
      /HUB_ADMIN_TOKEN.*16/,
    );
  });

  it("上传上限默认 2048 MB，非正数直接报错", () => {
    assert.equal(loadHubConfig(BASE_ENV).admin.maxUploadBytes, 2048 * 1024 * 1024);
    assert.equal(
      loadHubConfig({ ...BASE_ENV, HUB_ADMIN_MAX_UPLOAD_MB: "1" }).admin.maxUploadBytes,
      1024 * 1024,
    );
    assert.throws(
      () => loadHubConfig({ ...BASE_ENV, HUB_ADMIN_MAX_UPLOAD_MB: "0" }),
      /HUB_ADMIN_MAX_UPLOAD_MB/,
    );
  });

  it("管理页目录可配置", () => {
    assert.equal(
      loadHubConfig({ ...BASE_ENV, HUB_ADMIN_WEB_DIR: "custom-admin" }).admin.webDir,
      resolve("custom-admin"),
    );
  });
});

describe("管理台未启用", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  it("任意方法访问 /admin 下的路径都返回 404", async () => {
    const paths = [
      "/admin",
      "/admin/",
      "/admin/api/session",
      "/admin/api/overview",
      "/admin/assets/app.js",
      "/admin/plugins",
    ];
    for (const method of ["GET", "HEAD", "POST", "PUT", "DELETE"]) {
      for (const path of paths) {
        const response = await testHub.app.request(`${HUB_ORIGIN}${path}`, { method });
        assert.equal(response.status, 404, `${method} ${path}`);
      }
    }
  });

  it("更新源目录里的 admin 子目录同样不对外提供", async () => {
    await mkdir(join(testHub.hub.paths.staticDir, "admin"), { recursive: true });
    await writeFile(join(testHub.hub.paths.staticDir, "admin", "x.txt"), "x");
    const response = await testHub.app.request(`${HUB_ORIGIN}/admin/x.txt`);
    assert.equal(response.status, 404);
  });

  it("客户端接口与更新源不受影响", async () => {
    await writeFile(join(testHub.hub.paths.staticDir, "latest.yml"), "version: 1\n");
    assert.equal((await testHub.app.request(`${HUB_ORIGIN}/healthz`)).status, 200);
    assert.equal((await testHub.app.request(`${HUB_ORIGIN}/latest.yml`)).status, 200);
    assert.equal((await testHub.app.request(`${HUB_ORIGIN}/api/v1/client/configs`)).status, 200);
  });
});

describe("登录与会话", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    mock.timers.reset();
    await testHub.dispose();
  });

  const login = async (
    payload: unknown,
    options: { url?: string; headers?: Record<string, string> } = {},
  ): Promise<Response> =>
    await testHub.app.request(options.url ?? `${HUB_ORIGIN}/admin/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json", ...options.headers },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    });

  it("令牌错误返回 401 且不设置 Cookie", async () => {
    const response = await login({ token: "wrong-token-wrong-token" });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("set-cookie"), null);
    const body = (await response.json()) as { code: number; success: boolean };
    assert.equal(body.code, 401);
    assert.equal(body.success, false);
  });

  it("请求体不是合法登录格式返回 400", async () => {
    assert.equal((await login("not-json")).status, 400);
    assert.equal((await login({ token: 123 })).status, 400);
    assert.equal((await login({})).status, 400);
  });

  it("令牌正确时签发会话 Cookie，属性符合规格且不含令牌", async () => {
    const before = Date.now();
    const response = await login({ token: ADMIN_TOKEN });
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9_-]{32,};`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Path=\/admin(;|$)/);
    assert.match(cookie, /Max-Age=28800/);
    assert.doesNotMatch(cookie, /Secure/);
    assert.ok(!cookie.includes(ADMIN_TOKEN));

    const text = JSON.stringify(await response.json());
    assert.ok(!text.includes(ADMIN_TOKEN));
    const { data } = JSON.parse(text) as { data: { expiresAt: number } };
    assert.ok(data.expiresAt >= before + EIGHT_HOURS_MS - 1000);
  });

  it("经 https 到达（直连或代理声明）时 Cookie 带 Secure", async () => {
    const direct = await login(
      { token: ADMIN_TOKEN },
      { url: "https://hub.test/admin/api/session" },
    );
    assert.match(direct.headers.get("set-cookie") ?? "", /Secure/);
    const proxied = await login(
      { token: ADMIN_TOKEN },
      { headers: { "x-forwarded-proto": "https" } },
    );
    assert.match(proxied.headers.get("set-cookie") ?? "", /Secure/);
  });

  it("没有凭据访问受保护接口返回 401，响应不缓存", async () => {
    const result = await callAdmin(testHub, "GET", "/overview", { credential: null });
    assert.equal(result.status, 401);
    assert.equal(result.headers.get("cache-control"), "no-store");
  });

  it("会话 Cookie 与 Bearer 令牌都能访问，错误的 Bearer 返回 401", async () => {
    const cookie = await loginForCookie(testHub);
    assert.equal(
      (await callAdmin(testHub, "GET", "/overview", { credential: { cookie } })).status,
      200,
    );
    assert.equal((await callAdmin(testHub, "GET", "/overview")).status, 200);
    const wrong = await callAdmin(testHub, "GET", "/overview", {
      credential: { bearer: "wrong-token-wrong-token" },
    });
    assert.equal(wrong.status, 401);
    const forged = await callAdmin(testHub, "GET", "/overview", {
      credential: { cookie: `${SESSION_COOKIE_NAME}=forged-session-id` },
    });
    assert.equal(forged.status, 401);
  });

  it("GET /session 反映会话状态", async () => {
    const cookie = await loginForCookie(testHub);
    const active = await callAdmin<{ authenticated: boolean }>(testHub, "GET", "/session", {
      credential: { cookie },
    });
    assert.equal(active.status, 200);
    assert.equal(active.body.data.authenticated, true);
    assert.equal((await callAdmin(testHub, "GET", "/session", { credential: null })).status, 401);
  });

  it("登出后旧 Cookie 失效", async () => {
    const cookie = await loginForCookie(testHub);
    const logout = await callAdmin(testHub, "DELETE", "/session", {
      credential: { cookie },
      headers: { [CSRF_HEADER]: "1" },
    });
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/);
    assert.equal(
      (await callAdmin(testHub, "GET", "/overview", { credential: { cookie } })).status,
      401,
    );
  });

  it("会话 8 小时后过期", async () => {
    mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
    const cookie = await loginForCookie(testHub);
    mock.timers.tick(EIGHT_HOURS_MS - 1000);
    assert.equal(
      (await callAdmin(testHub, "GET", "/overview", { credential: { cookie } })).status,
      200,
    );
    mock.timers.tick(2000);
    assert.equal(
      (await callAdmin(testHub, "GET", "/overview", { credential: { cookie } })).status,
      401,
    );
  });

  it("最多保留 32 个会话，超出时淘汰最早的", async () => {
    const cookies: string[] = [];
    for (let index = 0; index < 33; index += 1) cookies.push(await loginForCookie(testHub));
    const first = await callAdmin(testHub, "GET", "/overview", {
      credential: { cookie: cookies[0]! },
    });
    const second = await callAdmin(testHub, "GET", "/overview", {
      credential: { cookie: cookies[1]! },
    });
    const last = await callAdmin(testHub, "GET", "/overview", {
      credential: { cookie: cookies[32]! },
    });
    assert.equal(first.status, 401);
    assert.equal(second.status, 200);
    assert.equal(last.status, 200);
  });
});

describe("跨站防护", () => {
  let testHub: TestHub;
  let cookie: string;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
    cookie = await loginForCookie(testHub);
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const putConfig = (headers: Record<string, string>) =>
    callAdmin(testHub, "PUT", "/config/csrfProbe", {
      credential: { cookie },
      json: { value: 1 },
      headers,
    });

  it("Cookie 凭据的写请求缺少 X-Hub-Admin 返回 403，携带后放行", async () => {
    assert.equal((await putConfig({})).status, 403);
    assert.equal((await putConfig({ [CSRF_HEADER]: "1" })).status, 200);
  });

  it("Origin 主机与 Host 不一致返回 403，一致时放行", async () => {
    const foreign = await putConfig({ [CSRF_HEADER]: "1", origin: "http://evil.example" });
    assert.equal(foreign.status, 403);
    const same = await putConfig({ [CSRF_HEADER]: "1", origin: HUB_ORIGIN });
    assert.equal(same.status, 200);
  });

  it("反向代理场景：X-Forwarded-Host 与 HUB_PUBLIC_URL 的主机视为同源", async () => {
    const proxied = await putConfig({
      [CSRF_HEADER]: "1",
      origin: "https://hub.example.com",
      "x-forwarded-host": "hub.example.com",
    });
    assert.equal(proxied.status, 200);

    const withPublicUrl = await createAdminTestHub({ HUB_PUBLIC_URL: "https://hub.corp.example" });
    try {
      const publicCookie = await loginForCookie(withPublicUrl);
      const result = await callAdmin(withPublicUrl, "PUT", "/config/csrfProbe", {
        credential: { cookie: publicCookie },
        json: { value: 1 },
        headers: { [CSRF_HEADER]: "1", origin: "https://hub.corp.example" },
      });
      assert.equal(result.status, 200);
    } finally {
      await withPublicUrl.dispose();
    }
  });

  it("Bearer 凭据与读请求不要求 X-Hub-Admin", async () => {
    const bearerWrite = await callAdmin(testHub, "PUT", "/config/csrfProbe", {
      json: { value: 2 },
    });
    assert.equal(bearerWrite.status, 200);
    const cookieRead = await callAdmin(testHub, "GET", "/config", { credential: { cookie } });
    assert.equal(cookieRead.status, 200);
  });
});

describe("防暴力破解", () => {
  afterEach(() => {
    mock.timers.reset();
  });

  it("登录失败按配置的固定延迟后才响应（默认约 400 ms）", async () => {
    const testHub = await createTestHub({ HUB_ADMIN_TOKEN: ADMIN_TOKEN });
    try {
      const startedAt = performance.now();
      const response = await testHub.app.request(`${HUB_ORIGIN}/admin/api/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: "wrong-token-wrong-token" }),
      });
      assert.equal(response.status, 401);
      assert.ok(performance.now() - startedAt >= 350);
    } finally {
      await testHub.dispose();
    }
  });

  it("60 秒内失败 10 次后返回 429 并带 Retry-After，窗口滑出后恢复", async () => {
    const testHub = await createAdminTestHub();
    try {
      mock.timers.enable({ apis: ["Date"], now: 1_700_000_000_000 });
      const attempt = async (token: string): Promise<Response> =>
        await testHub.app.request(`${HUB_ORIGIN}/admin/api/session`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        });

      for (let index = 0; index < 10; index += 1) {
        assert.equal((await attempt("wrong-token-wrong-token")).status, 401);
      }
      const blocked = await attempt(ADMIN_TOKEN);
      assert.equal(blocked.status, 429);
      const retryAfter = Number(blocked.headers.get("retry-after"));
      assert.ok(retryAfter >= 1 && retryAfter <= 60);

      mock.timers.tick(61_000);
      assert.equal((await attempt(ADMIN_TOKEN)).status, 200);
    } finally {
      await testHub.dispose();
    }
  });

  it("成功登录不计入失败次数", async () => {
    const testHub = await createAdminTestHub();
    try {
      for (let index = 0; index < 15; index += 1) await loginForCookie(testHub);
      assert.equal((await callAdmin(testHub, "GET", "/overview")).status, 200);
    } finally {
      await testHub.dispose();
    }
  });
});
