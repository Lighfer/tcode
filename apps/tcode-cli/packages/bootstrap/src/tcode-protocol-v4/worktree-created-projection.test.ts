// 回归：live 网关经 ConversationTopicPublisher.ingest -> applyEventAtomically 投递
// WorktreeCreated + TurnStarted 时，adoptProjection 必须保留 pendingWorktreeCreated，
// 否则首轮时间线会丢失 worktreeCreated marker。
import assert from "node:assert/strict";
import test from "node:test";
import {
  createSessionEvent,
  SessionEventType,
  type MessageId,
  type SessionId,
  type TraceId,
  type TurnId,
} from "@tcode/contracts";
import { ConversationTopicPublisher } from "./conversation-topic-publisher.js";

const sessionId = "session-wt-live" as SessionId;
const traceId = "trace-wt-live" as TraceId;

const WORKTREE_PAYLOAD = {
  path: "/tmp/tcode/worktrees/e0ae/test-repo",
  sha: "9e6d2f72d4",
  ref: "main",
  output: "HEAD is now at 9e6d2f7\n",
};

test("ConversationTopicPublisher.ingest 在首轮原子提交时保留 worktreeCreated marker", () => {
  const publisher = new ConversationTopicPublisher(sessionId, "live-worktree");

  publisher.ingest(
    createSessionEvent(SessionEventType.WorktreeCreated, sessionId, WORKTREE_PAYLOAD, {
      sequenceNumber: 1,
      traceId,
    }),
  );
  publisher.ingest(
    createSessionEvent(
      SessionEventType.TurnStarted,
      sessionId,
      {
        turnNumber: 1,
        input: "E2E_WORKTREE_TEST",
        messageId: "msg-user-1" as MessageId,
      },
      {
        sequenceNumber: 2,
        traceId,
        turnId: "turn-1" as TurnId,
      },
    ),
  );

  const rows = publisher.getSnapshot().rows.window;
  const markerIndex = rows.findIndex(
    (row) => row.kind === "timelineMarker" && row.marker.type === "worktreeCreated",
  );
  const turnHeaderIndex = rows.findIndex((row) => row.kind === "turnHeader");
  const userInputIndex = rows.findIndex((row) => row.kind === "userInput");

  assert.ok(markerIndex >= 0, "expected worktreeCreated marker in live snapshot");
  assert.ok(turnHeaderIndex > markerIndex, "expected turnHeader after worktreeCreated marker");
  assert.ok(userInputIndex > turnHeaderIndex, "expected userInput after turnHeader");

  const markerRow = rows[markerIndex]!;
  assert.equal(markerRow.kind, "timelineMarker");
  assert.equal(markerRow.lane, "lightBoundary");
  assert.deepEqual(markerRow.marker, {
    type: "worktreeCreated",
    ...WORKTREE_PAYLOAD,
  });
});

test("已有轮次后投递 WorktreeCreated 仍按 turnTailBoundary 落行", () => {
  const publisher = new ConversationTopicPublisher(sessionId, "live-worktree-tail");

  publisher.ingest(
    createSessionEvent(
      SessionEventType.TurnStarted,
      sessionId,
      {
        turnNumber: 1,
        input: "hello",
        messageId: "msg-user-1" as MessageId,
      },
      {
        sequenceNumber: 1,
        traceId,
        turnId: "turn-1" as TurnId,
      },
    ),
  );
  publisher.ingest(
    createSessionEvent(SessionEventType.WorktreeCreated, sessionId, WORKTREE_PAYLOAD, {
      sequenceNumber: 2,
      traceId,
      turnId: "turn-1" as TurnId,
    }),
  );

  const markerRow = publisher
    .getSnapshot()
    .rows.window.find(
      (row) => row.kind === "timelineMarker" && row.marker.type === "worktreeCreated",
    );
  assert.ok(markerRow && markerRow.kind === "timelineMarker");
  assert.equal(markerRow.lane, "turnTailBoundary");
});
