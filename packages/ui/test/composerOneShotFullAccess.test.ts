import assert from "node:assert/strict";
import test from "node:test";
import type { V4ComposerDraft } from "../src/v4/composer/composerDraftStore.js";
import {
  isOneShotFullAccessPending,
  reconcileComposerPermissionMode,
} from "../src/v4/composer/composerPermissionGrant.js";

const draft = (patch: Partial<V4ComposerDraft>): V4ComposerDraft => ({
  text: "",
  updatedAt: 1,
  ...patch,
});

test("菜单刚选完全访问、配对选择还在：待发送的一次性选择，显示标记", () => {
  assert.equal(
    isOneShotFullAccessPending({
      mode: "yolo",
      planEnabled: false,
      permissionModeSelection: { mode: "yolo", planEnabled: false },
    }),
    true,
  );
});

test("没有配对选择（卡片授权、旧草稿恢复）的完全访问不是一次性选择，不显示标记", () => {
  assert.equal(isOneShotFullAccessPending({ mode: "yolo", planEnabled: false }), false);
});

test("配对选择与当前权限不一致时按普通标签处理，不显示标记", () => {
  assert.equal(
    isOneShotFullAccessPending({
      mode: "yolo",
      planEnabled: true,
      permissionModeSelection: { mode: "yolo", planEnabled: false },
    }),
    false,
  );
});

test("其他权限模式即使有配对选择也不显示完全访问标记", () => {
  for (const mode of ["build", "edit", "guarded"] as const) {
    assert.equal(
      isOneShotFullAccessPending({
        mode,
        planEnabled: false,
        permissionModeSelection: { mode, planEnabled: false },
      }),
      false,
      mode,
    );
  }
});

// 以下两条固定一次性的成因：accepted 消费配对选择后，草稿按会话当前配置收紧。
test("配对选择被消费后，草稿的完全访问按会话配置 build 收紧回请求批准", () => {
  const consumed = draft({ mode: "yolo", planEnabled: false, permissionModeSelection: undefined });
  const next = reconcileComposerPermissionMode(consumed, { mode: "build", planEnabled: false });
  assert.equal(next.mode, "build");
});

test("会话配置本身已是完全访问（卡片授权）时，草稿不会被收紧", () => {
  const granted = draft({ mode: "yolo", planEnabled: false, permissionModeSelection: undefined });
  const next = reconcileComposerPermissionMode(granted, { mode: "yolo", planEnabled: false });
  assert.equal(next.mode, "yolo");
});
