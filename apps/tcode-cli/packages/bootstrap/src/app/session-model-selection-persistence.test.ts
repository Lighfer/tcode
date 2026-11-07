import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SESSION_ENTRY_MODEL_SELECTION, type SessionEntryInfo } from "@tcode/contracts";
import {
  persistSessionModelSelection,
  type SessionModelSelectionPersistenceDeps,
} from "./session-model-selection-persistence.js";

// 回归：新建草稿在首次活动前没有 session 行，App 初始化时设置模型/思考档位会向
// session_entry 写入稳定条目，必然触发 FOREIGN KEY constraint failed，
// 生产日志里 68 次新建会话有 52 次出现 session.model_selection.persist_failed。
const SESSION_ID = "session-1";

function createDeps(options: {
  persisted: boolean;
  selection?: { providerId: string; modelId: string; options?: { reasoningLevel?: string } };
  saveSessionEntry?: (entry: SessionEntryInfo) => Promise<void>;
}) {
  const saved: SessionEntryInfo[] = [];
  const warnings: Array<{ message: string; context: Record<string, unknown> }> = [];
  const deps = {
    logger: {
      warn: (message: string, context: Record<string, unknown>) => {
        warnings.push({ message, context });
      },
    },
    runtime: {
      getSessionModelSelection: () => options.selection,
      isSessionPersisted: () => options.persisted,
    },
    sessionId: SESSION_ID,
    sessionStore: {
      saveSessionEntry:
        options.saveSessionEntry ??
        (async (entry: SessionEntryInfo) => {
          saved.push(entry);
        }),
    },
    traceContext: { traceId: "trace-1" },
  } as unknown as SessionModelSelectionPersistenceDeps;

  return { deps, saved, warnings };
}

const selection = {
  providerId: "provider-a",
  modelId: "model-a",
  options: { reasoningLevel: "high" },
};

describe("会话模型选择的落盘时机", () => {
  it("草稿阶段不写存储，也不留失败日志", async () => {
    const { deps, saved, warnings } = createDeps({ persisted: false, selection });

    await persistSessionModelSelection(deps);

    assert.equal(saved.length, 0);
    assert.equal(warnings.length, 0);
  });

  it("已持久化会话写入稳定条目，且不更新会话活动时间", async () => {
    const { deps, saved, warnings } = createDeps({ persisted: true, selection });

    await persistSessionModelSelection(deps);

    assert.equal(warnings.length, 0);
    assert.equal(saved.length, 1);
    assert.equal(saved[0]!.id, `${SESSION_ID}:runtime-model-selection`);
    assert.equal(saved[0]!.sessionID, SESSION_ID);
    assert.equal(saved[0]!.type, SESSION_ENTRY_MODEL_SELECTION);
    assert.equal(saved[0]!.touchSession, false);
    assert.deepEqual(saved[0]!.data, {
      providerId: "provider-a",
      modelId: "model-a",
      options: { reasoningLevel: "high" },
    });
  });

  it("没有 options 时不写空 options 字段", async () => {
    const { deps, saved } = createDeps({
      persisted: true,
      selection: { providerId: "provider-a", modelId: "model-a" },
    });

    await persistSessionModelSelection(deps);

    assert.deepEqual(saved[0]!.data, { providerId: "provider-a", modelId: "model-a" });
  });

  it("还没有选型时什么都不写", async () => {
    const { deps, saved, warnings } = createDeps({ persisted: true });

    await persistSessionModelSelection(deps);

    assert.equal(saved.length, 0);
    assert.equal(warnings.length, 0);
  });

  it("已持久化会话写入失败只记 warn，不让切换失败", async () => {
    const { deps, warnings } = createDeps({
      persisted: true,
      selection,
      saveSessionEntry: async () => {
        throw new Error("disk is full");
      },
    });

    await persistSessionModelSelection(deps);

    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]!.context.event, "session.model_selection.persist_failed");
    assert.equal(warnings[0]!.context.error, "disk is full");
    assert.equal(warnings[0]!.context.modelId, "model-a");
    assert.equal(warnings[0]!.context.providerId, "provider-a");
    assert.equal(warnings[0]!.context.thoughtLevel, "high");
  });

  it("存储没有 saveSessionEntry 时静默跳过", async () => {
    const { deps, warnings } = createDeps({ persisted: true, selection });
    (deps.sessionStore as { saveSessionEntry?: unknown }).saveSessionEntry = undefined;

    await persistSessionModelSelection(deps);

    assert.equal(warnings.length, 0);
  });
});
