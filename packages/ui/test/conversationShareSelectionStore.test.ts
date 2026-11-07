import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import {
  DEFAULT_CONVERSATION_SHARE_ACCESS_MODE,
  getConversationShareDraft,
  useConversationShareSelectionStore,
} from "../src/store/conversationShareSelectionStore.js";

function accessModeOf(taskId: string) {
  return getConversationShareDraft(useConversationShareSelectionStore.getState(), taskId)
    .accessMode;
}

beforeEach(() => {
  useConversationShareSelectionStore.getState().resetForTests();
});

test("新任务打开分享弹层时默认「仅自己可见」，不默认对外开放", () => {
  assert.equal(DEFAULT_CONVERSATION_SHARE_ACCESS_MODE, "private");

  useConversationShareSelectionStore.getState().openShare("task-a");

  assert.equal(accessModeOf("task-a"), "private");
});

test("同一任务改选访问权限后，关闭再打开仍记住上次选择", () => {
  const store = useConversationShareSelectionStore.getState();
  store.openShare("task-a");
  store.setAccessMode("task-a", "public_readonly");
  store.closeShare("task-a");

  store.openShare("task-a");

  assert.equal(accessModeOf("task-a"), "public_readonly");
});

test("另一个任务不继承上一个任务的改选，回到默认值", () => {
  const store = useConversationShareSelectionStore.getState();
  store.openShare("task-a");
  store.setAccessMode("task-a", "public_importable");

  store.openShare("task-b");

  assert.equal(accessModeOf("task-b"), "private");
  assert.equal(accessModeOf("task-a"), "public_importable");
});
