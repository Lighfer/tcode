import assert from "node:assert/strict";
import test from "node:test";
import { resolveComposerDraftRestoreDecision } from "../src/v4/composer/composerDraftRestore.js";
import {
  clearV4ComposerDraftWorkspaceTransferRequest,
  consumeV4ComposerDraftWorkspaceTransferRequest,
  requestV4ComposerDraftWorkspaceTransfer,
} from "../src/v4/composer/composerDraftWorkspaceTransfer.js";

const scheduled = { contentRevision: 7, scopeToken: 3 };

test("晚到 rAF 前用户已经输入时放弃草稿恢复", () => {
  assert.equal(
    resolveComposerDraftRestoreDecision({
      scheduled,
      current: { contentRevision: 8, scopeToken: 3 },
    }),
    "skip-edited",
  );
});

test("切换会话或 scope 后旧恢复失效，A→B→A 也不能重放", () => {
  assert.equal(
    resolveComposerDraftRestoreDecision({
      scheduled,
      current: { contentRevision: 7, scopeToken: 4 },
    }),
    "stale",
  );
  assert.equal(
    resolveComposerDraftRestoreDecision({
      scheduled,
      current: { contentRevision: 7, scopeToken: 5 },
    }),
    "stale",
  );
});

test("空旧草稿正常恢复，但晚到时会因修订号变化保留新输入", () => {
  assert.equal(
    resolveComposerDraftRestoreDecision({
      scheduled,
      current: { contentRevision: 7, scopeToken: 3 },
    }),
    "apply",
  );
  assert.equal(
    resolveComposerDraftRestoreDecision({
      scheduled,
      current: { contentRevision: 9, scopeToken: 3 },
    }),
    "skip-edited",
  );
});

test("工作区草稿交接仍按原请求消费，无新输入时由新 scope 应用交接草稿", () => {
  clearV4ComposerDraftWorkspaceTransferRequest();
  try {
    const transition = {
      sourceWorkspacePath: "C:/repo-a",
      sourceWorkspaceIdentity: "local:C:/repo-a",
      targetWorkspacePath: "C:/repo-b",
      targetWorkspaceIdentity: "local:C:/repo-b",
    };
    requestV4ComposerDraftWorkspaceTransfer(transition);
    assert.equal(consumeV4ComposerDraftWorkspaceTransferRequest(transition), true);
    assert.equal(consumeV4ComposerDraftWorkspaceTransferRequest(transition), false);
    assert.equal(
      resolveComposerDraftRestoreDecision({
        scheduled,
        current: { contentRevision: 7, scopeToken: 3 },
      }),
      "apply",
    );
  } finally {
    clearV4ComposerDraftWorkspaceTransferRequest();
  }
});
