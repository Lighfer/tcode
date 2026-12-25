import assert from "node:assert/strict";
import test from "node:test";
import {
  countContextPrefixMessages,
  createRuntimeAssistantEntry,
  createRuntimeToolResultEntry,
  createRuntimeUserEntry,
  systemReminderAttachmentEntry,
} from "../../agent/message-history.js";
import { countCompactPreservedRuntimeMessages } from "./compact-preservation.js";
import { formatPlanFileReference } from "./plan-file-continuity.js";
import { buildProviderRequestMessages } from "./provider-request-messages.js";

const user = createRuntimeUserEntry("继续", { source: "real_user" });
const body = formatPlanFileReference({
  planFilePath: "/tmp/.tcode/plans/plan-1.md",
  planContent: "核对报表",
});
const plan = systemReminderAttachmentEntry("plan_file_reference", body);

test("计划引用按当前轮投递，有落点时进入中途 system，否则保留 user 包装", () => {
  const enabled = buildProviderRequestMessages({
    entries: [user, plan],
    useMidConversationSystem: true,
  });
  assert.deepEqual(
    enabled.messages.map(({ role, content }) => [role, content]),
    [
      ["user", "继续"],
      ["system", body],
    ],
  );
  for (const entries of [[user, plan], [plan]]) {
    const legacy = buildProviderRequestMessages({
      entries,
      useMidConversationSystem: entries.length === 1,
    });
    assert.equal(legacy.messages[0]?.role, "user");
    assert.equal(
      legacy.messages[0]?.content,
      "<system-reminder>\n" + body + "\n</system-reminder>",
    );
    assert.equal(legacy.messages.length, entries.length);
  }
});

test("压缩后补回的文件正文先于新输入且始终留在 user 侧", () => {
  const call = systemReminderAttachmentEntry(
    "resume_referenced_session_context",
    'Called the Read tool with the following input: {"file_path":"/tmp/sample.md"}',
  );
  const file = systemReminderAttachmentEntry(
    "resume_referenced_session_context",
    "Result of calling the Read tool:\n1\t表格正文",
  );
  for (const useMidConversationSystem of [true, false]) {
    const { messages } = buildProviderRequestMessages({
      entries: [user, call, file, plan],
      useMidConversationSystem,
      foldRemindersIntoToolResults: true,
    });
    assert.deepEqual(
      messages.map((message) => message.role),
      useMidConversationSystem
        ? ["user", "user", "user", "system"]
        : ["user", "user", "user", "user"],
    );
    assert.ok(String(messages[0]?.content).includes(call.content));
    assert.ok(String(messages[1]?.content).includes(file.content));
    assert.equal(messages[useMidConversationSystem ? 2 : 3]?.content, "继续");
    assert.ok(String(messages[useMidConversationSystem ? 3 : 2]?.content).includes(body));
  }
});

test("指令和技能公告属于历史，只有无来源的旧版提醒属于可替换前缀", () => {
  const legacy = createRuntimeUserEntry("<system-reminder>历史</system-reminder>");
  const announcements = [
    systemReminderAttachmentEntry("context_prefix", "项目说明"),
    systemReminderAttachmentEntry("skills_listing", "可用技能"),
  ];
  assert.equal(countContextPrefixMessages([legacy, ...announcements, user]), 1);
  assert.equal(countCompactPreservedRuntimeMessages(announcements), 2);
});

test("仅原生搜索成功后在整批结果末尾提示一次，不改变后续真实输入归属", () => {
  const entries = [
    createRuntimeAssistantEntry("", [
      { id: "search", name: "ToolSearch", input: { query: "select:Read" } },
      { id: "other", name: "Read", input: { file_path: "/tmp/sample.md" } },
    ]),
    createRuntimeToolResultEntry(
      "search",
      "ToolSearch",
      [{ type: "tool_reference", toolName: "Read" }],
      false,
    ),
    createRuntimeToolResultEntry("other", "Read", "报表", false),
    user,
  ];
  const result = buildProviderRequestMessages({ entries, loadedToolCallIds: new Set(["search"]) });
  assert.deepEqual(
    result.messages.map((message) => message.role),
    ["assistant", "tool", "tool", "user", "user"],
  );
  assert.equal(result.messages[3]?.content, "Tool loaded.");
  assert.deepEqual(result.originEntries[3], []);
  assert.equal(result.sourceEntries[4], user);
  assert.equal(result.diagnostics.latestRealUserMessageIndex, 4);
  assert.equal(buildProviderRequestMessages({ entries }).messages.length, 4);

  const folded = buildProviderRequestMessages({
    entries,
    foldRemindersIntoToolResults: true,
    loadedToolCallIds: new Set(["search"]),
  });
  assert.equal(folded.messages[3]?.content, "Tool loaded.\n");
  assert.equal(folded.diagnostics.latestRealUserMessageIndex, 4);
  assert.deepEqual(folded.originEntries[3], []);
});
