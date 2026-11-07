import assert from "node:assert/strict";
import test from "node:test";
import { MCP_SERVER_FAILURE_KINDS } from "@tcode/shared";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

test("每一种 MCP 失败分类在中英文里都有说明文案", () => {
  for (const kind of MCP_SERVER_FAILURE_KINDS) {
    const id = `settings.mcp.failure.${kind}` as keyof typeof zhCN;

    assert.ok(zhCN[id], `中文缺少 ${id}`);
    assert.ok((enUS as Record<string, string>)[id], `英文缺少 ${id}`);
  }
});

test("401 与 403 的说明指向请求头里的令牌与权限，不再写成网络问题", () => {
  assert.match(zhCN["settings.mcp.failure.authentication_required"], /请求头/);
  assert.match(zhCN["settings.mcp.failure.authentication_required"], /401/);
  assert.match(zhCN["settings.mcp.failure.access_denied"], /403/);
  assert.match(enUS["settings.mcp.failure.authentication_required"], /request headers/);
  assert.match(enUS["settings.mcp.failure.access_denied"], /403/);
});
