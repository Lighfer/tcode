import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOCALE_MESSAGES } from "../src/i18n/localeMessages.js";
import {
  findRevealTaskGroupId,
  matchesRevealTask,
  resolveActiveTaskRevealTarget,
} from "../src/project-sidebar/task-reveal.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");

test("新增五种界面语言均接入本地化消息映射", () => {
  for (const locale of ["es-ES", "pt-BR", "id-ID", "hi-IN", "tr-TR"] as const) {
    assert.ok(Object.keys(LOCALE_MESSAGES[locale]).length > 0, `${locale} 文案不能为空`);
  }
});

test("工作树任务定位按任务与工作区身份共同匹配", () => {
  const local = {
    taskId: "task-a",
    workspacePath: "C:\\repo",
    workspaceIdentity: "local:C:\\repo",
  };
  assert.equal(matchesRevealTask(local, { ...local }), true);
  assert.equal(
    matchesRevealTask(local, { ...local, workspaceIdentity: "remote:host-a:C:\\repo" }),
    false,
  );
});

test("新会话定位只接受当前活动任务，并在未读和归档视图停用", () => {
  const target = {
    taskId: "task-a",
    workspacePath: "C:\\repo",
    workspaceIdentity: "local:C:\\repo",
  };
  const request = { requestId: 1, target, view: "grouped" as const };
  const base = {
    request,
    activeTaskId: "task-a",
    workspacePath: "C:\\repo",
    workspaceIdentity: "local:C:\\repo",
  };
  assert.equal(resolveActiveTaskRevealTarget({ ...base, viewMode: "grouped" }), target);
  assert.equal(resolveActiveTaskRevealTarget({ ...base, viewMode: "timeline" }), target);
  assert.equal(resolveActiveTaskRevealTarget({ ...base, viewMode: "unread" }), null);
  assert.equal(resolveActiveTaskRevealTarget({ ...base, viewMode: "archived" }), null);
  assert.equal(resolveActiveTaskRevealTarget({ ...base, activeTaskId: "task-b" }), null);
  assert.equal(
    resolveActiveTaskRevealTarget({ ...base, workspaceIdentity: "remote:host-a:C:\\repo" }),
    null,
  );
});

test("分组视图能定位目标任务所属分组", () => {
  const target = {
    taskId: "task-b",
    workspacePath: "C:\\repo",
    workspaceIdentity: "local:C:\\repo",
  };
  const nodes = [
    {
      type: "group" as const,
      group: { id: "group-1" },
      tasks: [{ taskId: "task-a", workspacePath: "C:\\repo", workspaceIdentity: "local:C:\\repo" }],
    },
    {
      type: "group" as const,
      group: { id: "group-2" },
      tasks: [{ taskId: "task-b", workspacePath: "C:\\repo", workspaceIdentity: "local:C:\\repo" }],
    },
  ];
  assert.equal(findRevealTaskGroupId(nodes, target), "group-2");
  assert.equal(findRevealTaskGroupId(nodes, { ...target, taskId: "task-c" }), null);
});

test("已移除的语音、反馈和账号登录入口不会通过上游合并回流到界面", async () => {
  const files = [
    "v4/ConversationComposer.tsx",
    "v4/SessionPane.tsx",
    "settings/PluginStorePage.tsx",
  ];
  const sources = await Promise.all(files.map((file) => readFile(join(UI_SRC_DIR, file), "utf8")));
  assert.doesNotMatch(sources[0]!, /from\s+["']@\/voice-input\//u);
  assert.doesNotMatch(sources[1]!, /from\s+["']@\/feedback\//u);
  assert.doesNotMatch(sources[2]!, /\buseOAuth\s*\(/u);
});

test("Chrome 或 Edge 只有在用户显式选择后才显示扩展连接设置", async () => {
  const source = await readFile(
    join(UI_SRC_DIR, "settings/ChromeExtensionBridgeSetting.tsx"),
    "utf8",
  );
  assert.match(source, /settings\?\.browserUseDefaultBrowser\s*\?\?\s*"iab"/u);
  assert.match(source, /value === "iab"\s*\?\s*null\s*:\s*<ExtensionBrowserConnectionRow/u);
});
