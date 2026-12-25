import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { ApiClient } from "@tcode/shared";
import type { WireConversationRow } from "@tcode/shared/tcode-protocol-v4";
import { ConversationShareHttpClient } from "../src/conversation-share/conversationShareHttpClient.js";
import { ConversationShareService } from "../src/conversation-share/conversationShareService.js";
import type { ServiceLogger } from "../src/logger/serviceLogger.js";
import { ConversationShareMockApiClient } from "./helpers/conversationShareMockApiClient.js";

const SILENT_LOGGER: ServiceLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const NOW = 1_760_000_000_000;
const WORKSPACE = "/repo/demo";

function capabilities(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    content_block_versions: { workflow: 1 },
    ttl_ms: 86_400_000,
    min_ttl_ms: 3_600_000,
    max_ttl_ms: 2_592_000_000,
    access_modes: ["private", "public_readonly", "public_importable"],
    max_rows: 10_000,
    max_payload_bytes: 10 * 1024 * 1024,
    max_artifact_count: 20,
    max_artifact_bytes: 50 * 1024 * 1024,
    max_total_artifact_bytes: 200 * 1024 * 1024,
    allowed_artifacts: [
      { type: "pdf", extensions: ["pdf"], mime_types: ["application/pdf"] },
      { type: "text", extensions: ["txt"], mime_types: ["text/plain"] },
    ],
    ...overrides,
  };
}

function turnHeader(rowId: number, productTurnId: string): WireConversationRow {
  return {
    rowId,
    turnId: `turn-${productTurnId}`,
    productTurnId,
    entityId: `header-${productTurnId}`,
    createdAt: NOW,
    createdAtSeq: rowId,
    kind: "turnHeader",
    origin: "userInput",
    executionKind: "agent",
    state: "completedSuccess",
    startedAt: NOW,
    endedAt: NOW,
  };
}

function assistantText(
  rowId: number,
  productTurnId: string,
  text: string,
  entityId = `assistant-${productTurnId}`,
): WireConversationRow {
  return {
    rowId,
    turnId: `turn-${productTurnId}`,
    productTurnId,
    entityId,
    createdAt: NOW,
    createdAtSeq: rowId,
    kind: "assistantText",
    text,
    state: "complete",
  };
}

function pdfLinkTurn(
  rowId: number,
  productTurnId: string,
  fileName: string,
): WireConversationRow[] {
  return [
    turnHeader(rowId, productTurnId),
    assistantText(rowId + 1, productTurnId, `见 [${fileName}](${WORKSPACE}/${fileName})。`),
  ];
}

async function createHarness(
  t: TestContext,
  options: {
    rows: WireConversationRow[];
    capabilities?: Record<string, unknown>;
    files: Record<string, number>;
    attachmentStatBytes?: number;
  },
) {
  const root = await mkdtemp(join(tmpdir(), "tcode-share-budget-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const mockApi = new ConversationShareMockApiClient({
    now: () => NOW,
    ttlMs: 86_400_000,
    shareBaseUrl: "http://hub.local/cn/share",
  });
  const caps = capabilities(options.capabilities);
  const apiClient: ApiClient = {
    async request(input, init) {
      if (new URL(String(input)).pathname.endsWith("/shares/capabilities")) {
        return new Response(JSON.stringify({ code: 0, msg: "", data: caps }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return mockApi.request(input, init);
    },
  };
  const httpClient = new ConversationShareHttpClient({
    apiClient,
    baseUrl: "http://hub.local/api/v1",
    tokenProvider: async () => "device-token-abc",
  });
  const statCalls: string[] = [];
  const artifactSource = {
    async stat(input: { ref: string }) {
      statCalls.push(input.ref);
      const size = options.files[input.ref];
      if (size === undefined) {
        throw Object.assign(new Error("not found"), { code: "ENOENT" });
      }
      return { canonicalPath: input.ref, size };
    },
    async read(input: { ref: string }) {
      const size = options.files[input.ref] ?? 0;
      return { bytes: new Uint8Array(size).fill(1), canonicalPath: input.ref };
    },
  };
  const service = new ConversationShareService({
    tcodeAgentService: {
      async conversationRowsRangeV4() {
        return {
          atLogEpoch: "epoch-1",
          atRevision: 3,
          hasMore: false,
          rows: options.rows,
        };
      },
      async conversationAttachmentStatV4() {
        return { mediaType: "text/plain", totalBytes: options.attachmentStatBytes ?? 4 };
      },
    } as never,
    client: httpClient,
    artifactSource,
    tcodeSessionService: {} as never,
    conversationWorkspaceRoot: join(root, "conversations"),
    shareWebUrl: "http://hub.local/cn/share",
    now: () => NOW,
    logger: SILENT_LOGGER,
  });
  return { service, statCalls };
}

test("跨轮引用同一文件返回相同预算键且不误报数量上限", async (t) => {
  const { service } = await createHarness(t, {
    rows: [...pdfLinkTurn(1, "pt-1", "report.pdf"), ...pdfLinkTurn(3, "pt-2", "report.pdf")],
    files: { [`${WORKSPACE}/report.pdf`]: 600 },
    capabilities: {
      max_artifact_count: 1,
      max_artifact_bytes: 100_000,
      max_total_artifact_bytes: 100_000,
    },
  });

  const result = await service.preflight({
    workspacePath: WORKSPACE,
    sessionId: "session-1",
    selection: { kind: "productTurns", productTurnIds: ["pt-1", "pt-2"] },
  });
  assert.equal(
    result.blockingIssues.some(
      (issue) =>
        issue.code === "artifact_count_limit" || issue.code === "artifact_total_size_limit",
    ),
    false,
  );
  assert.equal(result.turnResults.length, 2);
  const budgets = result.turnResults.map((entry) => entry.artifactBudget);
  assert.ok(budgets[0]?.items.length === 1);
  assert.ok(budgets[1]?.items.length === 1);
  assert.equal(budgets[0]!.items[0]!.key, budgets[1]!.items[0]!.key);
  assert.equal(budgets[0]!.items[0]!.bytes, 600);
  assert.equal(budgets[0]!.countLimit, 1);
  assert.equal(budgets[0]!.bytesLimit, 100_000);
});

test("单轮文件超限只落在该轮缓存，不把问题扩散到整组", async (t) => {
  const { service } = await createHarness(t, {
    rows: [...pdfLinkTurn(1, "pt-1", "big.pdf"), ...pdfLinkTurn(3, "pt-2", "small.pdf")],
    files: {
      [`${WORKSPACE}/big.pdf`]: 2_000,
      [`${WORKSPACE}/small.pdf`]: 500,
    },
    capabilities: { max_artifact_bytes: 1_000 },
  });

  const result = await service.preflight({
    workspacePath: WORKSPACE,
    sessionId: "session-1",
    selection: { kind: "productTurns", productTurnIds: ["pt-1", "pt-2"] },
  });
  const sizeIssue = result.blockingIssues.find((issue) => issue.code === "artifact_size_limit");
  assert.ok(sizeIssue);
  assert.equal(sizeIssue.productTurnId, "pt-1");
  assert.equal(sizeIssue.turnOrdinal, 1);
  assert.equal(sizeIssue.artifactDisplayName, "big.pdf");
  assert.equal(sizeIssue.actual, 2_000);
  assert.equal(sizeIssue.limit, 1_000);
  const byTurn = new Map(result.turnResults.map((entry) => [entry.productTurnId, entry]));
  assert.ok(
    byTurn.get("pt-1")!.blockingIssues.some((issue) => issue.code === "artifact_size_limit"),
  );
  assert.deepEqual(byTurn.get("pt-2")!.blockingIssues, []);
  assert.equal(byTurn.get("pt-1")!.artifactBudget!.items.length, 0);
  assert.equal(byTurn.get("pt-2")!.artifactBudget!.items.length, 1);
});

test("整批数量与总大小超限只在顶层阻断，按轮只返回该轮预算", async (t) => {
  const { service } = await createHarness(t, {
    rows: [...pdfLinkTurn(1, "pt-1", "one.pdf"), ...pdfLinkTurn(3, "pt-2", "two.pdf")],
    files: {
      [`${WORKSPACE}/one.pdf`]: 600,
      [`${WORKSPACE}/two.pdf`]: 600,
    },
    capabilities: {
      max_artifact_count: 1,
      max_artifact_bytes: 10_000,
      max_total_artifact_bytes: 1_000,
    },
  });

  const result = await service.preflight({
    workspacePath: WORKSPACE,
    sessionId: "session-1",
    selection: { kind: "productTurns", productTurnIds: ["pt-1", "pt-2"] },
  });
  const countIssue = result.blockingIssues.find((issue) => issue.code === "artifact_count_limit");
  const totalIssue = result.blockingIssues.find(
    (issue) => issue.code === "artifact_total_size_limit",
  );
  assert.equal(countIssue?.actual, 2);
  assert.equal(countIssue?.limit, 1);
  assert.equal(totalIssue?.actual, 1_200);
  assert.equal(totalIssue?.limit, 1_000);
  for (const entry of result.turnResults) {
    assert.equal(
      entry.blockingIssues.some(
        (issue) =>
          issue.code === "artifact_count_limit" || issue.code === "artifact_total_size_limit",
      ),
      false,
    );
    assert.equal(entry.artifactBudget?.items.length, 1);
    assert.equal(entry.artifactBudget?.items[0]?.bytes, 600);
  }
});

test("附件缺少扩展名不按 txt 误判，只产生类型跳过提示且不计入预算", async (t) => {
  const { service } = await createHarness(t, {
    rows: [
      turnHeader(1, "pt-1"),
      {
        rowId: 2,
        turnId: "turn-pt-1",
        productTurnId: "pt-1",
        entityId: "u-att",
        createdAt: NOW,
        createdAtSeq: 2,
        kind: "userInput",
        origin: "realUser",
        text: "请查看附件",
        attachments: [
          {
            ref: "att-1",
            fileName: "README",
            mime: "text/plain",
            bytes: 4,
          },
        ],
      },
      assistantText(3, "pt-1", "已收到。"),
    ],
    files: {},
  });

  const result = await service.preflight({
    workspacePath: WORKSPACE,
    sessionId: "session-1",
    selection: { kind: "productTurns", productTurnIds: ["pt-1"] },
  });
  const warning = result.skippableWarnings.find(
    (issue) => issue.code === "artifact_type_not_allowed",
  );
  assert.ok(warning);
  assert.equal(warning.artifactDisplayName, "README");
  assert.equal(warning.artifactType, "unknown");
  assert.equal(warning.extension, undefined);
  assert.equal(result.turnResults[0]?.artifactBudget?.items.length, 0);
});

test("工作流合成摘要行不把产物标题当成工作区文件引用", async (t) => {
  const { service, statCalls } = await createHarness(t, {
    rows: [
      turnHeader(1, "pt-1"),
      assistantText(
        2,
        "pt-1",
        `见 [fake.pdf](${WORKSPACE}/fake.pdf)。`,
        "workflow-share-fallback-1",
      ),
    ],
    files: { [`${WORKSPACE}/fake.pdf`]: 500 },
  });

  const result = await service.preflight({
    workspacePath: WORKSPACE,
    sessionId: "session-1",
    selection: { kind: "productTurns", productTurnIds: ["pt-1"] },
  });
  assert.equal(result.turnResults[0]?.artifactBudget?.items.length, 0);
  assert.deepEqual(result.skippableWarnings, []);
  assert.deepEqual(statCalls, []);
});
