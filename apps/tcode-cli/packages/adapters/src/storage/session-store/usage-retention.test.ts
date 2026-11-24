import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createProjectId, createSessionId, createToolCallId, createTurnId } from "@tcode/contracts";
import { createSqliteSessionStore } from "./sqlite-session-store.js";

const DAY = 24 * 60 * 60 * 1000;

describe("session-store usage permanent retention (no 30-day prune)", () => {
  it("retains model/turn/tool usage rows older than 30 days across subsequent writes and preserves hub revision", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "tcode-usage-retention-"));
    const dbPath = join(tempRoot, "session.sqlite");
    const store = await createSqliteSessionStore({ dbPath });
    const sessionID = createSessionId("usage-retention-sess");
    const turnOld = createTurnId("turn-old");
    const turnNew = createTurnId("turn-new");
    const now = 1_900_000_000_000;
    const oldTs = now - 90 * DAY;

    try {
      await store.createSession({
        id: sessionID,
        projectID: createProjectId("usage-retention-proj"),
        slug: "usage-retention",
        directory: tempRoot,
        title: "usage retention",
        version: "0.1.0",
      });

      await store.recordModelUsage({
        id: "old-model",
        logicalRequestId: "req-old",
        sessionID,
        turnID: turnOld,
        querySource: "main_turn",
        providerId: "p",
        modelId: "model-a",
        status: "completed",
        startedAt: oldTs,
        inputTokens: 100,
        outputTokens: 20,
        computedTotalTokens: 120,
      });
      await store.upsertTurnUsage({
        sessionID,
        turnID: turnOld,
        status: "completed",
        startedAt: oldTs,
        durationMs: 1000,
        computedTotalTokens: 120,
      });
      await store.upsertToolUsage({
        id: "old-tool",
        sessionID,
        turnID: turnOld,
        toolCallID: createToolCallId("c-old"),
        toolName: "Read",
        status: "completed",
        startedAt: oldTs,
        durationMs: 50,
      });

      // Trigger fresh writes 90 days later; historical rows MUST NOT be pruned.
      await store.recordModelUsage({
        id: "new-model",
        logicalRequestId: "req-new",
        sessionID,
        turnID: turnNew,
        querySource: "main_turn",
        providerId: "p",
        modelId: "model-a",
        status: "completed",
        startedAt: now,
        inputTokens: 40,
        outputTokens: 10,
        computedTotalTokens: 50,
      });
      await store.upsertTurnUsage({
        sessionID,
        turnID: turnNew,
        status: "completed",
        startedAt: now,
        durationMs: 500,
        computedTotalTokens: 50,
      });
      await store.upsertToolUsage({
        id: "new-tool",
        sessionID,
        turnID: turnNew,
        toolCallID: createToolCallId("c-new"),
        toolName: "Read",
        status: "completed",
        startedAt: now,
        durationMs: 30,
      });

      const fullRange = await store.queryAppUsage({
        since: oldTs - DAY,
        until: now + DAY,
        tzOffsetMs: 0,
      });
      expect(fullRange.totals.totalTokens).toBe(170);
      expect(fullRange.totals.modelRequestCount).toBe(2);
      expect(fullRange.turnTotals.totalTurns).toBe(2);
      expect(fullRange.toolTotals.toolCallCount).toBe(2);

      const pendingDelivery = await store.readHubUsageBatch("http://hub.local");
      expect(pendingDelivery.map((item) => item.localId).sort()).toEqual([
        "new-model",
        "old-model",
      ]);
    } finally {
      store.close();
      await rm(tempRoot, { force: true, recursive: true });
    }
  });
});
