import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { resolveSelectionActionMenuItems } from "../src/v4/SelectionActionMenu.js";
import {
  clearConversationSelectionReferenceScope,
  createConversationSelectionReference,
  dispatchConversationSelectionAdd,
  getConversationSelectionReferenceScope,
  getSentConversationSelections,
  recordSentConversationSelections,
  setConversationSelectionReferenceScope,
} from "../src/lib/conversationSelectionReference.js";

const WORKSPACE_KEY = "local:C:/Projects/side-chat-selection";
const PARENT_SESSION_ID = "parent-session";
const CHILD_SESSION_ID = "side-chat-session";
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");

function withWindowEventTarget<T>(run: () => T): T {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: new EventTarget(),
  });
  try {
    return run();
  } finally {
    if (originalWindowDescriptor) {
      Object.defineProperty(globalThis, "window", originalWindowDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
  }
}

test("选区动作解析：辅助对话只保留注释，不再提供在辅助对话中提问", () => {
  assert.deepEqual(
    resolveSelectionActionMenuItems({
      onComment: () => {},
      onAskInSideChat: () => {},
    }),
    ["comment", "ask-in-side-chat"],
  );
  assert.deepEqual(resolveSelectionActionMenuItems({ onComment: () => {} }), ["comment"]);
  assert.deepEqual(resolveSelectionActionMenuItems({}), ["add-to-task"]);
  assert.deepEqual(resolveSelectionActionMenuItems({ singleLimit: true, onComment: () => {} }), []);
});

test("辅助对话添加并发送选区注释只写子会话作用域，父会话时间线引用和已发送标记不变", () => {
  const parentReference = createConversationSelectionReference({
    sourceSessionId: PARENT_SESSION_ID,
    sourceRowId: 1,
    contentType: "assistant",
    text: "父会话原文",
    anchor: { regionIndex: 0, start: 0, end: 5 },
  });
  const childReference = createConversationSelectionReference({
    sourceSessionId: CHILD_SESSION_ID,
    sourceRowId: 2,
    contentType: "assistant",
    text: "辅助对话原文",
    comment: "辅助对话评论",
    anchor: { regionIndex: 0, start: 0, end: 6 },
  });
  setConversationSelectionReferenceScope(PARENT_SESSION_ID, WORKSPACE_KEY, [parentReference]);
  setConversationSelectionReferenceScope(CHILD_SESSION_ID, WORKSPACE_KEY, []);
  try {
    const result = withWindowEventTarget(() =>
      dispatchConversationSelectionAdd({
        targetSessionId: CHILD_SESSION_ID,
        workspaceKey: WORKSPACE_KEY,
        reference: childReference,
      }),
    );
    assert.equal(result.ok, true);
    assert.deepEqual(getConversationSelectionReferenceScope(PARENT_SESSION_ID, WORKSPACE_KEY), [
      parentReference,
    ]);
    assert.deepEqual(getConversationSelectionReferenceScope(CHILD_SESSION_ID, WORKSPACE_KEY), [
      childReference,
    ]);

    recordSentConversationSelections(CHILD_SESSION_ID, WORKSPACE_KEY, [childReference]);
    assert.deepEqual(getSentConversationSelections(CHILD_SESSION_ID, WORKSPACE_KEY), [
      childReference,
    ]);
    assert.deepEqual(getSentConversationSelections(PARENT_SESSION_ID, WORKSPACE_KEY), []);
  } finally {
    clearConversationSelectionReferenceScope(PARENT_SESSION_ID, WORKSPACE_KEY);
    clearConversationSelectionReferenceScope(CHILD_SESSION_ID, WORKSPACE_KEY);
  }
});

test("SessionPane 为辅助对话启用注释，并按 side chat 隐藏递归的辅助对话入口", async () => {
  const source = await readFile(new URL("../src/v4/SessionPane.tsx", import.meta.url), "utf8");
  const commentSupport =
    /const selectionCommentSupported = useSelectionCommentSupport\([\s\S]*?\);/u.exec(
      source,
    )?.[0] ?? "";
  assert.ok(commentSupport);
  assert.doesNotMatch(commentSupport, /selectionSideChat/u);

  const selectionActionsStart = source.indexOf("selectionActions={");
  const askIndex = source.indexOf("onAskInSideChat: handleOpenSelectionSideConversation");
  const selectionActionsSource = source.slice(selectionActionsStart, askIndex + 100);
  assert.match(selectionActionsSource, /!isDraft\s*&&\s*sessionId\s*&&\s*!readOnly\s*\?/u);
  assert.doesNotMatch(selectionActionsSource, /!selectionSideChat/u);
  assert.match(selectionActionsSource, /commentEnabled:\s*selectionCommentSupported/u);
  assert.match(
    selectionActionsSource,
    /selectionSideChat\s*\?\s*\{\}\s*:\s*\{[\s\S]*onAskInSideChat:\s*handleOpenSelectionSideConversation/u,
  );
});
