import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createLocalTtftExporter } from "./localTtftExporter.js";
import { createRendererActionTraceExporter } from "./rendererActionTraceExporter.js";

let collector: Server;
let receivedRequests = 0;
let otlpEnv: Record<string, string>;

before(async () => {
  collector = createServer((request, response) => {
    receivedRequests += 1;
    request.resume();
    response.end();
  });
  await new Promise<void>((resolve) => collector.listen(0, "127.0.0.1", resolve));
  const { port } = collector.address() as AddressInfo;
  otlpEnv = {
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`,
    OTEL_EXPORTER_OTLP_HEADERS: "authorization=secret",
  };
});

after(async () => {
  collector.closeAllConnections();
  await new Promise<void>((resolve) => collector.close(() => resolve()));
});

test("配置了 OTLP 端点也不会创建动作追踪导出器", () => {
  assert.equal(createRendererActionTraceExporter(otlpEnv), undefined);
});

test("配置了 OTLP 端点，本地 TTFT 导出器也不会向采集端发送任何请求", async () => {
  const exporter = createLocalTtftExporter({
    env: otlpEnv,
    version: "0.0.0-test",
    logger: { warn() {} },
  });
  exporter.enqueue({ rendererInstanceId: "renderer", dropped: 0, records: [] });
  await exporter.shutdown();
  assert.equal(receivedRequests, 0);
});
