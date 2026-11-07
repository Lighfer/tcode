import assert from "node:assert/strict";
import test from "node:test";
import { tcodeProtocolMethods } from "@tcode/shared";
import { resolveRequestTimeoutKeepReason } from "../src/tcode-agent/tcodeAgentRequestTimeoutPolicy.js";

test("插件页面调用与取消通知超时后保留 Agent 连接", () => {
  const uiCallReason = resolveRequestTimeoutKeepReason(tcodeProtocolMethods.mcpUiCallTool);
  assert.ok(uiCallReason, "mcp/uiCallTool 超时不应回收 Agent");
  assert.match(uiCallReason, /权限确认/);

  assert.ok(
    resolveRequestTimeoutKeepReason(tcodeProtocolMethods.workspaceCancelGenerateText),
    "取消通知超时保持原有的保留连接行为",
  );
});

test("其他协议方法超时仍然回收失去响应的 Agent", () => {
  for (const method of [
    tcodeProtocolMethods.mcpUiOpenInstance,
    tcodeProtocolMethods.mcpUiReadResource,
    tcodeProtocolMethods.mcpUiCancelCall,
    "plugins/list",
    "session/send",
  ]) {
    assert.equal(resolveRequestTimeoutKeepReason(method), undefined, method);
  }
});
