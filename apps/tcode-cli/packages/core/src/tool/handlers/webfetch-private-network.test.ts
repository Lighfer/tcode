import assert from "node:assert/strict";
import test from "node:test";
import type {
  HttpClientPort,
  HttpClientRequest,
  HttpClientResponse,
  Model,
} from "@tcode/contracts";
import type { ToolExecutionContext } from "../types.js";
import { assertWebFetchLiteralEgress } from "./webfetch-egress-guard.js";
import { clearWebFetchCacheForTests, webFetchHandler } from "./webfetch.js";
import { fetchAndExtractContent } from "./webfetch-network.js";
import { isPermittedRedirect, normalizeWebFetchUrl } from "./webfetch-url.js";

/** 内网开关开启时的放行范围与拒绝提示；开关关闭的行为由 webfetch-egress-messages.test.ts 固定。 */
const ALLOW = { allowPrivateNetwork: true } as const;

function captureMessage(action: () => void): string {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  assert.fail("预期被拒绝，但没有抛出错误");
}

/** 记录每次出站请求的假 HTTP 端口，用来证明“被拒绝时没有发出请求”。 */
function createRecordingPort(html: string): {
  port: HttpClientPort;
  requests: HttpClientRequest[];
} {
  const requests: HttpClientRequest[] = [];
  const body = new TextEncoder().encode(html);
  const port: HttpClientPort = {
    async request(request): Promise<HttpClientResponse> {
      requests.push(request);
      return {
        url: request.url,
        status: 200,
        statusText: "OK",
        headers: { "content-type": "text/html; charset=utf-8" },
        body,
        bytes: body.byteLength,
        durationMs: 1,
      };
    },
  };
  return { port, requests };
}

function createContext(options: {
  port: HttpClientPort;
  privateNetworkEnabled?: boolean;
}): ToolExecutionContext {
  // 只填写 WebFetch 实际读取的字段；处理提示用的模型直接返回固定摘要。
  const model = {
    optionSpecs: {
      reasoningLevel: { values: ["low"] },
      maxOutputTokens: { max: 4096 },
    },
    generateText: async () => ({ text: "内网页面摘要" }),
  } as unknown as Model;
  return {
    toolCallId: "call-private-network",
    traceId: "trace-private-network",
    sessionId: "session-private-network",
    abortSignal: new AbortController().signal,
    workingDirectory: process.cwd(),
    workspaceRoot: process.cwd(),
    httpClientPort: options.port,
    model,
    ...(options.privateNetworkEnabled === undefined
      ? {}
      : { webFetchPrivateNetworkEnabled: options.privateNetworkEnabled }),
  } as unknown as ToolExecutionContext;
}

test("开启内网访问后放行本机主机名，并保留 http 协议", () => {
  const local = normalizeWebFetchUrl("http://localhost:3000/a", ALLOW);
  assert.equal(local.protocol, "http:");
  assert.equal(local.hostname, "localhost");

  assert.doesNotThrow(() => normalizeWebFetchUrl("https://printer.local/", ALLOW));
  assert.doesNotThrow(() => normalizeWebFetchUrl("https://app.localhost/", ALLOW));
  assert.doesNotThrow(() => assertWebFetchLiteralEgress(new URL("http://localhost:3000/"), ALLOW));
});

test("开启内网访问后放行不含点的内网主机名，并保留 http 协议", () => {
  const wiki = normalizeWebFetchUrl("http://wiki/home", ALLOW);
  assert.equal(wiki.protocol, "http:");
  assert.equal(wiki.hostname, "wiki");

  // 没有开启时保持原有行为：不含点的主机名不被当作公网主机名。
  assert.throws(() => normalizeWebFetchUrl("http://wiki/home"), /Invalid URL/u);
});

test("没有开启内网访问时，本机主机名仍被拒绝", () => {
  assert.throws(() => normalizeWebFetchUrl("http://localhost:3000/a"), /WebFetch 只能访问公网/u);
  assert.throws(
    () => normalizeWebFetchUrl("http://localhost:3000/a", { allowPrivateNetwork: false }),
    /WebFetch 只能访问公网/u,
  );
});

test("开启内网访问后放行回环、私网和唯一本地字面地址", () => {
  for (const url of [
    "http://127.0.0.1:8080/",
    "http://10.1.2.3/",
    "http://172.16.0.9/",
    "http://172.31.255.1/",
    "http://192.168.1.5/",
    "http://[::1]/",
    "http://[fd12:3456::1]/",
    // IPv4 映射与 NAT64 写法还原成 IPv4 后按同一规则判断。
    "http://[::ffff:192.168.1.5]/",
    "http://[64:ff9b::c0a8:105]/",
  ]) {
    assert.doesNotThrow(() => assertWebFetchLiteralEgress(new URL(url), ALLOW), url);
  }

  for (const url of ["http://127.0.0.1:8080/x", "http://192.168.1.5:8080/x", "http://[::1]/x"]) {
    assert.equal(normalizeWebFetchUrl(url, ALLOW).protocol, "http:", url);
  }
});

test("开启内网访问后仍拒绝链路本地、未指定、组播和其他保留地址", () => {
  for (const url of [
    "http://169.254.169.254/latest/meta-data/",
    "http://169.254.1.1/",
    "http://0.0.0.0/",
    "http://224.0.0.1/",
    "http://255.255.255.255/",
    "http://100.64.0.1/",
    "http://198.18.0.1/",
    "http://192.0.0.5/",
    "http://240.0.0.1/",
    "http://[fe80::1]/",
    "http://[ff02::1]/",
    "http://[::]/",
    "http://[::ffff:169.254.169.254]/",
  ]) {
    const message = captureMessage(() => assertWebFetchLiteralEgress(new URL(url), ALLOW));
    assert.match(message, /即使开启了内网访问/u, url);
    assert.match(message, /安全/u, url);
  }
});

test("没有开启内网访问时，拒绝提示指向设置里的内网开关", () => {
  const message = captureMessage(() => assertWebFetchLiteralEgress(new URL("http://192.168.1.5/")));
  assert.match(message, /WebFetch 不能访问本机、内网或保留地址/u);
  assert.match(message, /允许网页抓取访问本机和内网/u);
});

test("开启内网访问后公网 http 地址仍升级为 https", () => {
  assert.equal(normalizeWebFetchUrl("http://example.com/x", ALLOW).protocol, "https:");
  assert.equal(normalizeWebFetchUrl("http://8.8.8.8/x", ALLOW).protocol, "https:");
});

test("同主机重定向按内网开关判断本机主机名", () => {
  const from = new URL("http://localhost:3000/a");
  const to = new URL("http://localhost:3000/b");
  assert.equal(isPermittedRedirect(from, to), false);
  assert.equal(isPermittedRedirect(from, to, ALLOW), true);
});

test("工具上下文开启内网访问时，请求以原协议发往内网地址", async () => {
  const { port, requests } = createRecordingPort("<html><body><h1>内网页面</h1></body></html>");
  const context = createContext({ port, privateNetworkEnabled: true });

  const fetched = await fetchAndExtractContent({
    context,
    originalUrl: "http://127.0.0.1:8080/page",
    url: normalizeWebFetchUrl("http://127.0.0.1:8080/page", ALLOW),
  });

  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, "http://127.0.0.1:8080/page");
  assert.ok("content" in fetched, "应返回正文，而不是重定向或 HTTP 错误结果");
  assert.match(fetched.content, /内网页面/u);
});

test("工具上下文没有开启内网访问时，不向内网地址发出请求", async () => {
  const { port, requests } = createRecordingPort("<html><body>不应被读取</body></html>");
  const context = createContext({ port });

  await assert.rejects(
    fetchAndExtractContent({
      context,
      originalUrl: "https://192.168.1.5/page",
      url: normalizeWebFetchUrl("https://192.168.1.5/page"),
    }),
    /WebFetch 不能访问本机、内网或保留地址/u,
  );
  assert.equal(requests.length, 0);
});

test("内网抓取结果的缓存不会在关闭内网访问后继续返回", async () => {
  clearWebFetchCacheForTests();
  const { port, requests } = createRecordingPort("<html><body><p>内网正文</p></body></html>");
  const input = { url: "http://192.168.1.5:8080/doc", prompt: "总结" };

  const opened = (await webFetchHandler(
    input,
    createContext({ port, privateNetworkEnabled: true }),
  )) as { cacheHit: boolean; result: string };
  assert.equal(opened.cacheHit, false);
  assert.equal(opened.result, "内网页面摘要");
  assert.equal(requests.length, 1);

  // 关闭后同一个 URL 必须回到拒绝，而不是命中上一轮写入的缓存。
  await assert.rejects(
    Promise.resolve(webFetchHandler(input, createContext({ port, privateNetworkEnabled: false }))),
    /WebFetch 不能访问本机、内网或保留地址/u,
  );
  assert.equal(requests.length, 1);

  // 再次开启后仍可使用缓存，说明被拒绝的调用没有清掉有效条目。
  const reopened = (await webFetchHandler(
    input,
    createContext({ port, privateNetworkEnabled: true }),
  )) as { cacheHit: boolean };
  assert.equal(reopened.cacheHit, true);
  assert.equal(requests.length, 1);
  clearWebFetchCacheForTests();
});
