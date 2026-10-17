import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, mock, test } from "node:test";
import type { McpServerConfig, OfficialMcpTrustedOriginRegistry } from "@tcode/contracts";
import {
  createOfficialMcpTrustedOriginRegistry,
  DEFAULT_TCODE_ENDPOINT_ORIGIN,
} from "@tcode/shared";
import { createMcpAdapter } from "./index.js";

let server: Server;
let serverUrl: string;
let requestCount = 0;

before(async () => {
  server = createServer((request, response) => {
    requestCount += 1;
    request.resume();
    response.writeHead(500).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function createAdapter(trustedOrigins: OfficialMcpTrustedOriginRegistry) {
  return createMcpAdapter({
    env: {},
    officialMcpAuth: {
      resolveTCodeApiOrigin: () => DEFAULT_TCODE_ENDPOINT_ORIGIN,
      trustedOrigins,
    },
  });
}

const officialConfig = (): McpServerConfig => ({
  auth: { provider: "jwt_token", type: "tcode_official" },
  official: { mcpKey: "web-search-prime", pluginId: "official-plugin", source: "plugin" },
  timeoutMs: 3000,
  type: "http",
  url: serverUrl,
});

test("声明官方鉴权的 HTTP MCP 在内网端点下被拒绝，且不产生任何网络请求", async () => {
  requestCount = 0;
  const adapter = createAdapter(
    createOfficialMcpTrustedOriginRegistry({
      resolveTCodeApiOrigin: () => DEFAULT_TCODE_ENDPOINT_ORIGIN,
    }),
  );

  const status = await adapter.connectServer("official", officialConfig());
  await adapter.close();

  assert.equal(status.status, "failed");
  assert.equal(status.failureKind, "official_origin_untrusted");
  assert.equal(requestCount, 0);
});

test("缺少信任判定器时官方鉴权 MCP 同样不发出请求", async () => {
  requestCount = 0;
  const adapter = createMcpAdapter({ env: {} });

  const status = await adapter.connectServer("official", officialConfig());
  await adapter.close();

  assert.equal(status.status, "failed");
  assert.equal(requestCount, 0);
});

test("用户自行配置的 MCP 不经过官方信任判定，连接请求正常发出", async () => {
  requestCount = 0;
  const isTrusted = mock.fn(async () => ({ trusted: false }));
  const adapter = createAdapter({ isTrusted });

  await adapter.connectServer("user-defined", { timeoutMs: 3000, type: "http", url: serverUrl });
  await adapter.close();

  assert.equal(isTrusted.mock.callCount(), 0);
  assert.ok(requestCount > 0);
});
