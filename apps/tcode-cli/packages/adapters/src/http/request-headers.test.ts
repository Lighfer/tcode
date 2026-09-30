import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createNodeHttpClientAdapter } from "./index.js";

let server: Server;
let baseUrl: string;
let receivedHeaders: IncomingHttpHeaders | undefined;

before(async () => {
  server = createServer((request, response) => {
    receivedHeaders = request.headers;
    response.end("ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("HTTP 客户端只发送调用方给定的自定义头，不附加追踪标识", async () => {
  const adapter = createNodeHttpClientAdapter();

  const response = await adapter.request({ url: baseUrl, headers: { "x-custom": "1" } });

  assert.equal(response.status, 200);
  assert.equal(receivedHeaders?.["x-custom"], "1");
  const customHeaderNames = Object.keys(receivedHeaders ?? {}).filter((name) =>
    name.startsWith("x-"),
  );
  assert.deepEqual(customHeaderNames, ["x-custom"]);
});
