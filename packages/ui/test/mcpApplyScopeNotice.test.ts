import assert from "node:assert/strict";
import test from "node:test";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import type { IntlInstance } from "../src/i18n/IntlProvider.js";
import {
  MCP_APPLIES_TO_NEW_TASKS_TOAST_KEY,
  buildMcpAppliesToNewTasksToast,
} from "../src/settings/mcpApplyScopeNotice.js";

function createIntl(messages: Record<string, string>): IntlInstance {
  return {
    formatMessage({ id }, values) {
      let message = messages[id] ?? id;
      for (const [key, value] of Object.entries(values ?? {})) {
        message = message.replaceAll(`{${key}}`, String(value));
      }
      return message;
    },
  };
}

test("提示是带稳定去重键的信息类提示，不要求用户操作", () => {
  const { options } = buildMcpAppliesToNewTasksToast(createIntl(zhCN));

  assert.equal(options.variant, "info");
  assert.equal(options.dedupeKey, MCP_APPLIES_TO_NEW_TASKS_TOAST_KEY);
  assert.equal(options.actionLabel, undefined);
  assert.ok(
    options.durationMs !== undefined && options.durationMs > 0,
    "提示应自动消失，不能像错误提示那样常驻",
  );
});

test("标题与正文说明已创建的任务不受影响、新建任务才用上本次修改", () => {
  const { message } = buildMcpAppliesToNewTasksToast(createIntl(zhCN));

  const [title, ...bodyLines] = message.split("\n");
  assert.equal(title, "MCP 修改只对新建任务生效");
  assert.match(bodyLines.join("\n"), /已创建的任务继续使用原来的工具/);
  assert.match(bodyLines.join("\n"), /新建任务后才会用上本次修改/);
  assert.doesNotMatch(message, /已保存|已更新/, "提示只说明生效范围，不声明写入结果");
});

test("英文提示同样区分已有任务与新建任务", () => {
  const { message } = buildMcpAppliesToNewTasksToast(createIntl(enUS));

  const [title, ...bodyLines] = message.split("\n");
  assert.equal(title, "MCP changes apply to new tasks only");
  assert.match(bodyLines.join("\n"), /Existing tasks keep their current tools/);
  assert.match(bodyLines.join("\n"), /Start a new task to use this change/);
});

test("中英文文案齐全，没有退化成文案 id", () => {
  for (const messages of [zhCN, enUS] as Array<Record<string, string>>) {
    for (const id of [
      "settings.mcp.appliesToNewTasks.title",
      "settings.mcp.appliesToNewTasks.description",
    ]) {
      assert.ok(messages[id], `缺少文案: ${id}`);
    }
  }
});
