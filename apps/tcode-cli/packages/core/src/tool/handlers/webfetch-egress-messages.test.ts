import assert from "node:assert/strict";
import test from "node:test";
import { assertWebFetchLiteralEgress } from "./webfetch-egress-guard.js";
import { normalizeWebFetchUrl } from "./webfetch-url.js";

/** 拒绝回环与内网地址是安全策略；提示必须是中文，并说明这是限制而不是临时故障。 */
function captureMessage(action: () => void): string {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  assert.fail("预期被拒绝，但没有抛出错误");
}

test("localhost 与 .local 主机名被拒绝，并说明只能访问公网", () => {
  for (const url of [
    "https://localhost:8080/",
    "https://printer.local/",
    "https://app.localhost/",
  ]) {
    const message = captureMessage(() => normalizeWebFetchUrl(url));
    assert.match(message, /WebFetch 只能访问公网/u, url);
    assert.match(message, /安全/u, url);
  }
});

test("回环、私网和保留地址被拒绝，并说明限制范围", () => {
  for (const url of [
    "https://127.0.0.1/",
    "https://192.168.1.5/",
    "https://10.0.0.8/",
    "https://[::1]/",
    "https://0.0.0.0/",
  ]) {
    const message = captureMessage(() => assertWebFetchLiteralEgress(new URL(url)));
    assert.match(message, /WebFetch 不能访问本机、内网或保留地址/u, url);
    assert.match(message, /安全/u, url);
  }
});

test("localhost 字面量在出站层同样给出中文原因", () => {
  const message = captureMessage(() => assertWebFetchLiteralEgress(new URL("https://localhost/")));
  assert.match(message, /WebFetch 不能访问本机或内网主机名/u);
});

test("公网地址不受影响", () => {
  assert.doesNotThrow(() => assertWebFetchLiteralEgress(new URL("https://8.8.8.8/")));
  assert.doesNotThrow(() => normalizeWebFetchUrl("https://example.com/path"));
});
