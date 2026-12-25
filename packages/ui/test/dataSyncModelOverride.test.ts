import assert from "node:assert/strict";
import test from "node:test";
import {
  formatModelOverride,
  type FormatMessage,
} from "../src/data-sync/ui/dataSyncPresentation.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

const format: FormatMessage = ({ id }, values) =>
  zhCN[id]!.replace(/\{(model|level)\}/gu, (_, name: string) => String(values?.[name]));

test("内置子智能体同步摘要明确区分模型、思考档位和跟随主模型", () => {
  const source = "remoteSync.subagents.builtInModel";
  const target = "remoteSync.subagents.targetModel";
  const follow = { modelId: "", inheritParentModel: true };
  assert.equal(formatModelOverride(format, source, follow), "内置 · 跟随主模型");
  assert.equal(formatModelOverride(format, target, follow), "远端：跟随主模型");
  assert.equal(formatModelOverride(format, target, { modelId: "assistant" }), "远端：assistant");
  assert.equal(
    formatModelOverride(format, source, { modelId: "assistant", reasoningLevel: "high" }),
    "内置 · 模型 assistant · 推理档位 high",
  );
});
