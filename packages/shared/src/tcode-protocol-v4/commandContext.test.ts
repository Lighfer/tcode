import assert from "node:assert/strict";
import test from "node:test";
import { parseCommandEnvelope } from "./command.js";
import {
  COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH,
  normalizeCommandContextProjectName,
} from "./command-context.js";

function sendTextEnvelope(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    commandId: "command-1",
    clientId: "client-1",
    sessionId: "session-1",
    type: "sendText",
    payload: { text: "你好" },
    issuedAt: 1,
    ...extra,
  };
}

test("命令信封接受 Host 写入的项目名，并原样保留", () => {
  const parsed = parseCommandEnvelope(
    sendTextEnvelope({ context: { projectName: "智能文档解析" } }),
  );

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.envelope.context, { projectName: "智能文档解析" });
});

test("没有 context 的信封保持有效（旧 Host 不写该字段）", () => {
  const parsed = parseCommandEnvelope(sendTextEnvelope());

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.envelope.context, undefined);
});

test("context 内的未知字段被忽略，后续 Host 增加字段不会让当前 CLI 拒绝命令", () => {
  const parsed = parseCommandEnvelope(
    sendTextEnvelope({ context: { projectName: "demo", futureField: 1 } }),
  );

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.envelope.context, { projectName: "demo" });
});

test("空项目名被拒绝：没有项目时 Host 不应写入该字段", () => {
  const parsed = parseCommandEnvelope(sendTextEnvelope({ context: { projectName: "" } }));

  assert.equal(parsed.ok, false);
});

test(`项目名恰为 ${COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH} 个字符时有效，多 1 个字符被拒绝`, () => {
  const atLimit = "a".repeat(COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH);

  assert.equal(
    parseCommandEnvelope(sendTextEnvelope({ context: { projectName: atLimit } })).ok,
    true,
  );
  assert.equal(
    parseCommandEnvelope(sendTextEnvelope({ context: { projectName: `${atLimit}a` } })).ok,
    false,
  );
});

test("字符上限按码点计：代理对算一个字符，Host 截断后的值不会被误拒", () => {
  // 每个表情在 UTF-16 里占两个码元；按码元计会在 100 个表情处超限。
  const emojiName = "😀".repeat(COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH);

  assert.equal(
    parseCommandEnvelope(sendTextEnvelope({ context: { projectName: emojiName } })).ok,
    true,
  );
  assert.equal(
    parseCommandEnvelope(sendTextEnvelope({ context: { projectName: `${emojiName}😀` } })).ok,
    false,
  );
});

test("整理项目名：去掉首尾空白，空白名等同没有项目", () => {
  assert.equal(normalizeCommandContextProjectName("  my app \n"), "my app");
  assert.equal(normalizeCommandContextProjectName("   \t\n"), undefined);
  assert.equal(normalizeCommandContextProjectName(""), undefined);
});

test("整理项目名：超长时按码点截断，不劈开代理对，且结果能通过协议校验", () => {
  const longName = `${"😀".repeat(COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH)}尾部会被截掉`;

  const normalized = normalizeCommandContextProjectName(longName);

  assert.equal(normalized, "😀".repeat(COMMAND_CONTEXT_PROJECT_NAME_MAX_LENGTH));
  assert.equal(
    parseCommandEnvelope(sendTextEnvelope({ context: { projectName: normalized } })).ok,
    true,
  );
});

test("整理项目名：不超长的中文名称原样保留", () => {
  assert.equal(normalizeCommandContextProjectName("智能文档解析系统"), "智能文档解析系统");
});
