import assert from "node:assert/strict";
import test from "node:test";
import { TCODE_AGENT_PROVIDER_NOT_READY_MESSAGE } from "./model-selection-types.js";

test("没有可用模型供应商时的提示指向设置页，不要求登录或账号", () => {
  assert.match(TCODE_AGENT_PROVIDER_NOT_READY_MESSAGE, /设置/u);
  assert.doesNotMatch(TCODE_AGENT_PROVIDER_NOT_READY_MESSAGE, /登录|账号/u);
});
