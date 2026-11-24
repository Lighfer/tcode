import assert from "node:assert/strict";
import test from "node:test";
import { createHelpAppConfigReader } from "./helpAppConfig.js";

function createConfigResponse(zhUrl: string, status = 200): Response {
  return new Response(
    JSON.stringify({
      code: 0,
      data: {
        configs: {
          feedbackUrl: {
            community_urls: {
              "zh-CN": zhUrl,
            },
          },
        },
      },
    }),
    {
      status,
      headers: { "content-type": "application/json" },
    },
  );
}

test("helpAppConfig 缓存键按 url 与 authorization 隔离且大小写不敏感", async () => {
  const requests: Array<{ url: string; auth: string | null }> = [];
  let currentNow = 1_000;
  const read = createHelpAppConfigReader({
    now: () => currentNow,
    fetchImpl: async (input, init) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get("authorization");
      requests.push({ url, auth });
      return createConfigResponse(`https://hub.internal/${auth ?? "anon"}`);
    },
  });

  const url = "http://192.168.9.164:51234/api/v1/client/configs?app_version=0.0.22";

  const anon1 = await read(url);
  const anon2 = await read(url, { "X-Client-Language": "zh-CN" });
  const userA1 = await read(url, { Authorization: "Bearer token-a" });
  const userA2 = await read(url, { authorization: "Bearer token-a" });
  const userB = await read(url, [["authorization", "Bearer token-b"]]);

  assert.equal(anon1.community_urls?.["zh-CN"], "https://hub.internal/anon");
  assert.equal(anon2.community_urls?.["zh-CN"], "https://hub.internal/anon");
  assert.equal(userA1.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
  assert.equal(userA2.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
  assert.equal(userB.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-b");
  assert.equal(requests.length, 3);

  // 调用方修改返回对象不影响缓存内部状态。
  if (userA1.community_urls) {
    userA1.community_urls["zh-CN"] = "https://mutated.invalid";
  }
  const userA3 = await read(url, { Authorization: "Bearer token-a" });
  assert.equal(userA3.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
});

test("helpAppConfig 并发请求仅在相同 url 与 authorization 时复用在途请求", async () => {
  let calls = 0;
  const resolvers: Array<() => void> = [];
  const read = createHelpAppConfigReader({
    fetchImpl: async (_input, init) => {
      calls += 1;
      const auth = new Headers(init?.headers).get("authorization");
      await new Promise<void>((resolve) => {
        resolvers.push(resolve);
      });
      return createConfigResponse(`https://hub.internal/${auth ?? "anon"}`);
    },
  });

  const url = "http://192.168.9.164:51234/api/v1/client/configs?app_version=0.0.22";
  const p1 = read(url, { Authorization: "Bearer token-a" });
  const p2 = read(url, { authorization: "Bearer token-a" });
  const p3 = read(url, { Authorization: "Bearer token-b" });

  assert.equal(calls, 2);
  while (resolvers.length > 0) {
    resolvers.shift()?.();
  }

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(r1.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
  assert.equal(r2.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
  assert.equal(r3.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-b");
});

test("helpAppConfig 首次失败清理对应缓存键且过期回退仅作用于对应身份", async () => {
  let currentNow = 1_000;
  let shouldFail = true;
  let calls = 0;
  const read = createHelpAppConfigReader({
    now: () => currentNow,
    fetchImpl: async (_input, init) => {
      calls += 1;
      const auth = new Headers(init?.headers).get("authorization");
      if (shouldFail) {
        return new Response("error", { status: 503 });
      }
      return createConfigResponse(`https://hub.internal/${auth ?? "anon"}`);
    },
  });

  const url = "http://192.168.9.164:51234/api/v1/client/configs?app_version=0.0.22";

  await assert.rejects(
    () => read(url, { Authorization: "Bearer token-a" }),
    /Help config HTTP 503/u,
  );
  shouldFail = false;
  const recovered = await read(url, { Authorization: "Bearer token-a" });
  assert.equal(recovered.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
  assert.equal(calls, 2);

  // 过期后仅 token-a 存在 LKG；不同 authorization 仍须触发独立请求并抛出错误。
  currentNow += 60 * 60 * 1000 + 1;
  shouldFail = true;
  const lkg = await read(url, { Authorization: "Bearer token-a" });
  assert.equal(lkg.community_urls?.["zh-CN"], "https://hub.internal/Bearer token-a");
  await assert.rejects(
    () => read(url, { Authorization: "Bearer token-b" }),
    /Help config HTTP 503/u,
  );
  assert.equal(calls, 4);
});
