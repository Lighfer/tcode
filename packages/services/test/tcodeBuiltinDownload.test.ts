import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, describe, it } from "node:test";
import { downloadTCodeBuiltinRelease } from "@tcode/provider-node";

const ENDPOINT = "http://hub.internal.example:51234";

describe("内置目录下载边界", () => {
  let releaseText: string;

  before(async () => {
    releaseText = await readFile(
      new URL("../../../config/provider/tcode-builtin.json", import.meta.url),
      "utf8",
    );
  });

  function stubRequest(downloadUrl: string | undefined) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const request = async (url: string | URL, init: RequestInit): Promise<Response> => {
      calls.push({ url: String(url), init });
      if (new URL(url).pathname === "/api/v1/client/configs") {
        const configs =
          downloadUrl === undefined ? {} : { builtin_provider_config_json: downloadUrl };
        return new Response(JSON.stringify({ code: 0, data: { configs } }), { status: 200 });
      }
      return new Response(releaseText, { status: 200 });
    };
    return { calls, request };
  }

  const download = (downloadUrl: string | undefined) => {
    const stub = stubRequest(downloadUrl);
    const result = downloadTCodeBuiltinRelease({
      endpointOrigin: ENDPOINT,
      appVersion: "0.0.0",
      platform: "win32-x64",
      request: stub.request,
    });
    return { ...stub, result };
  };

  it("控制面未下发目录地址时返回空结果，仅发起一次请求", async () => {
    const { calls, result } = download(undefined);
    assert.equal(await result, null);
    assert.equal(calls.length, 1);
  });

  it("与服务端点同源的 http 地址可以下载，请求不携带凭据且不跟随重定向", async () => {
    const { calls, result } = download(`${ENDPOINT}/zcode/builtin/release.json`);
    assert.equal((await result)?.revision, JSON.parse(releaseText).revision);
    assert.equal(calls.length, 2);
    for (const { init } of calls) {
      assert.equal(init.method, "GET");
      assert.equal(init.credentials, "omit");
      assert.equal(init.redirect, "error");
    }
  });

  it("https 地址可以指向其他来源", async () => {
    const { calls, result } = download("https://cdn.internal.example/builtin/release.json");
    assert.ok(await result);
    assert.equal(calls[1]?.url, "https://cdn.internal.example/builtin/release.json");
  });

  it("不同源的 http 地址被拒绝，且不会发起目录请求", async () => {
    const { calls, result } = download("http://other.internal.example:8080/release.json");
    await assert.rejects(result, /^Error: TCode Built-in client-config: unsafe download url$/);
    assert.equal(calls.length, 1);
  });

  it("端口不同即视为不同源", async () => {
    const { calls, result } = download("http://hub.internal.example:9999/release.json");
    await assert.rejects(result, /unsafe download url/);
    assert.equal(calls.length, 1);
  });

  it("携带用户名或密码的地址一律拒绝，错误信息不回显地址", async () => {
    for (const url of [
      "https://user:secret@cdn.internal.example/release.json",
      "http://user:secret@hub.internal.example:51234/release.json",
    ]) {
      const { calls, result } = download(url);
      await assert.rejects(result, (error: Error) => {
        assert.match(error.message, /unsafe download url/);
        assert.doesNotMatch(error.message, /secret|cdn\.internal/);
        return true;
      });
      assert.equal(calls.length, 1);
    }
  });
});
