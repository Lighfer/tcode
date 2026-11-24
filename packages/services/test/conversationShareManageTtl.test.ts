import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { WireConversationRow } from "@tcode/shared/tcode-protocol-v4";
import {
  ConversationShareClientError,
  ConversationShareHttpClient,
} from "../src/conversation-share/conversationShareHttpClient.js";
import { ConversationShareService } from "../src/conversation-share/conversationShareService.js";
import type { ServiceLogger } from "../src/logger/serviceLogger.js";
import { ConversationShareMockApiClient } from "./helpers/conversationShareMockApiClient.js";

const SILENT_LOGGER: ServiceLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function createSampleRows(): WireConversationRow[] {
  const ts = 1_760_000_000_000;
  return [
    {
      rowId: 1,
      turnId: "turn-1",
      productTurnId: "pt-1",
      entityId: "th-1",
      createdAt: ts,
      createdAtSeq: 1,
      kind: "turnHeader",
      origin: "userInput",
      executionKind: "agent",
      state: "completedSuccess",
      startedAt: ts,
      endedAt: ts,
    },
    {
      rowId: 2,
      turnId: "turn-1",
      productTurnId: "pt-1",
      entityId: "u-1",
      createdAt: ts,
      createdAtSeq: 2,
      kind: "userInput",
      origin: "realUser",
      text: "请帮我总结变更",
    },
    {
      rowId: 3,
      turnId: "turn-1",
      productTurnId: "pt-1",
      entityId: "a-1",
      createdAt: ts,
      createdAtSeq: 3,
      kind: "assistantText",
      text: "已完成总结。",
      state: "complete",
    },
  ];
}

async function createServiceHarness(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "tcode-share-manage-ttl-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const now = 1_760_000_000_000;
  const mockApi = new ConversationShareMockApiClient({
    now: () => now,
    ttlMs: 86_400_000,
    ttlRange: { minMs: 3_600_000, maxMs: 2_592_000_000 },
    shareBaseUrl: "http://hub.local/cn/share",
  });
  const httpClient = new ConversationShareHttpClient({
    apiClient: mockApi,
    baseUrl: "http://hub.local/api/v1",
    tokenProvider: async () => "device-token-abc",
  });
  const rows = createSampleRows();
  const agentService = {
    async conversationRowsRangeV4() {
      return {
        atLogEpoch: "epoch-1",
        atRevision: 3,
        hasMore: false,
        rows,
      };
    },
  };
  const service = new ConversationShareService({
    tcodeAgentService: agentService as never,
    client: httpClient,
    artifactSource: {} as never,
    tcodeSessionService: {} as never,
    conversationWorkspaceRoot: join(root, "conversations"),
    shareWebUrl: "http://hub.local/cn/share",
    now: () => now,
    logger: SILENT_LOGGER,
  });
  return { service, now };
}

test("conversation-share preflight 返回 ttlOptions，publish 透传 ttl_ms/source_session_id，且支持撤回(410/3218)/恢复/删除", async (t) => {
  const { service, now } = await createServiceHarness(t);

  const preflight = await service.preflight({
    workspacePath: "/repo/demo",
    sessionId: "session-abc",
    selection: { kind: "productTurns", productTurnIds: ["pt-1"] },
  });
  assert.ok(preflight.ttlOptions);
  assert.equal(preflight.ttlOptions.minMs, 3_600_000);
  assert.equal(preflight.ttlOptions.maxMs, 2_592_000_000);
  assert.equal(preflight.ttlOptions.defaultMs, 86_400_000);

  await assert.rejects(
    service.publish(
      {
        workspacePath: "/repo/demo",
        sessionId: "session-abc",
        title: "越界有效期",
        accessMode: "public_readonly",
        ttlMs: 1_000,
        selection: { kind: "productTurns", productTurnIds: ["pt-1"] },
        disclosureAcceptedAt: now,
        clientRequestId: "req-invalid-ttl",
      },
      "op-invalid",
    ),
    (error: unknown) => (error as { kind?: string }).kind === "feature_disabled",
  );

  const sevenDaysMs = 7 * 86_400_000;
  const published = await service.publish(
    {
      workspacePath: "/repo/demo",
      sessionId: "session-abc",
      title: "会话总结分享",
      accessMode: "public_readonly",
      ttlMs: sevenDaysMs,
      selection: { kind: "productTurns", productTurnIds: ["pt-1"] },
      disclosureAcceptedAt: now,
      clientRequestId: "req-valid-ttl",
    },
    "op-valid",
  );
  assert.equal(published.expires_at, now + sevenDaysMs);

  const listed = await service.listManagedShares({});
  assert.equal(listed.items.length, 1);
  assert.equal(listed.next_cursor, undefined);
  const item = listed.items[0]!;
  assert.equal(item.status, "active");
  assert.equal(item.source_session_id, "session-abc");
  assert.equal(item.share_code, published.share_code);

  const revoked = await service.revokeManagedShare(item.share_id);
  assert.equal(revoked.status, "revoked");

  await assert.rejects(
    service.getPreview(item.share_code),
    (error: unknown) =>
      error instanceof ConversationShareClientError &&
      error.kind === "revoked" &&
      error.status === 410 &&
      error.code === 3218,
  );

  const restored = await service.restoreManagedShare(item.share_id);
  assert.equal(restored.status, "active");
  const preview = await service.getPreview(item.share_code);
  assert.equal(preview.share.title, "会话总结分享");

  await service.deleteManagedShare(item.share_id);
  const afterDelete = await service.listManagedShares({});
  assert.deepEqual(afterDelete.items, []);
});
