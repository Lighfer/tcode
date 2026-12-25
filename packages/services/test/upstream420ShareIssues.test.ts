import assert from "node:assert/strict";
import test from "node:test";
import type { WireConversationRow } from "@tcode/shared/tcode-protocol-v4";
import { SHARE_CONTENT_LIMITS } from "@tcode/shared";
import { sanitizeConversationShareIssues } from "../src/conversation-share/conversationShare.js";
import type { ConversationShareFailureIssue } from "../src/conversation-share/conversationShare.js";
import { buildConversationSharePublicProjection } from "../src/conversation-share/conversationSharePublicProjection.js";

test("分享 issue 截断前稳定排序：文件与阻断问题优先于工具展示降级 warning", () => {
  const degraded: ConversationShareFailureIssue[] = Array.from({ length: 4 }, (_, index) => ({
    code: index % 2 === 0 ? "content_unavailable" : "tool_presentation_limit",
    scope: "turn",
    turnOrdinal: index + 1,
    ...(index === 2 ? { actual: 12, limit: 10 } : {}),
  }));
  const blocking: ConversationShareFailureIssue[] = [
    { code: "artifact_upload_missing", scope: "artifact", artifactDisplayName: "报告.pdf" },
    { code: "payload_size_limit", scope: "conversation", actual: 40, limit: 32 },
    { code: "artifact_corrupted", scope: "artifact", extension: "png" },
  ];
  const result = sanitizeConversationShareIssues([
    ...degraded.slice(0, 2),
    blocking[0]!,
    degraded[2]!,
    blocking[1]!,
    degraded[3]!,
    blocking[2]!,
  ]);

  assert.equal(result.issueCount, 7);
  assert.equal(result.omittedIssueCount, 2);
  assert.deepEqual(
    result.issues.map((issue) => issue.code),
    [
      "artifact_upload_missing",
      "payload_size_limit",
      "artifact_corrupted",
      "content_unavailable",
      "tool_presentation_limit",
    ],
  );
  assert.deepEqual(result.issues[3], {
    code: "content_unavailable",
    scope: "turn",
    turnOrdinal: 1,
  });
});

test("分享 issue 脱敏会丢弃带路径或超长的诊断文本", () => {
  const result = sanitizeConversationShareIssues([
    {
      code: "artifact_upload_missing",
      scope: "artifact",
      artifactDisplayName: "C:\\Users\\secret\\report.pdf",
      extension: "pdf",
    },
    {
      code: "network",
      scope: "transport",
      artifactDisplayName: "ok-name.pdf",
      allowedFormats: ["pdf"],
    },
  ]);
  assert.equal(result.issues[0]?.artifactDisplayName, undefined);
  assert.equal(result.issues[0]?.extension, "pdf");
  assert.equal(result.issues[1]?.artifactDisplayName, "ok-name.pdf");
  assert.deepEqual(result.issues[1]?.allowedFormats, ["pdf"]);
});

function createToolRows(count: number): WireConversationRow[] {
  const header: WireConversationRow = {
    rowId: 0,
    turnId: "turn-1",
    productTurnId: "product-turn-1",
    createdAt: 1_700_000_000_000,
    createdAtSeq: 0,
    kind: "turnHeader",
    origin: "userInput",
    state: "completedSuccess",
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_000_001_000,
  } as WireConversationRow;
  const toolRows = Array.from({ length: count }, (_, index) => ({
    rowId: index + 1,
    turnId: "turn-1",
    entityId: `entity-${index + 1}`,
    productTurnId: "product-turn-1",
    createdAt: 1_700_000_000_000 + index,
    createdAtSeq: index + 1,
    kind: "toolCall",
    toolCallId: `tool-${index + 1}`,
    toolName: "mcp_tool",
    status: "success",
    inputText: "{}",
    output: {
      text: "ok",
      display: {
        kind: "mcp_tool",
        serverName: "server",
        toolName: "tool",
      },
    },
  }));
  return [header, ...(toolRows as unknown as WireConversationRow[])];
}

test("分享公开投影：工具展示块受内容块总配额限制并准确统计省略数量", () => {
  const rows = createToolRows(SHARE_CONTENT_LIMITS.blocks + 3);
  const projection = buildConversationSharePublicProjection({
    rows,
    selectedProductTurnIds: ["product-turn-1"],
    toolPresentation: true,
  });

  assert.equal(projection.contentBlocks?.length, SHARE_CONTENT_LIMITS.blocks);
  assert.equal(
    projection.contentBlocks?.every((block) => block.type === "tool-presentation"),
    true,
  );
  assert.equal(projection.omittedToolPresentationCount, 3);
  assert.equal(projection.contentBlocks?.length, rows.length - 1 - 3);
});

test("分享公开投影：工作流内容块优先占用配额，工具块从剩余空间截断", () => {
  const rows = createToolRows(SHARE_CONTENT_LIMITS.blocks + 5);
  const contentDraft = {
    entityId: "entity-1",
    productTurnId: "product-turn-1",
    capturedAt: 1_700_000_000_000,
    payload: {
      name: "测试流程",
      completion: true,
      graph: { steps: [], lanes: [], participants: [], handoffs: [] },
      artifacts: [],
    },
  };
  const projection = buildConversationSharePublicProjection({
    rows,
    selectedProductTurnIds: ["product-turn-1"],
    contentDrafts: [contentDraft, { ...contentDraft, entityId: "entity-2" }],
    toolPresentation: true,
  });

  assert.equal(projection.contentBlocks?.length, SHARE_CONTENT_LIMITS.blocks);
  assert.equal(projection.contentBlocks?.[0]?.type, "workflow");
  assert.equal(projection.contentBlocks?.[1]?.type, "workflow");
  assert.equal(projection.contentBlocks?.[2]?.type, "tool-presentation");
  assert.equal(
    projection.contentBlocks?.filter((block) => block.type === "tool-presentation").length,
    SHARE_CONTENT_LIMITS.blocks - 2,
  );
  assert.equal(projection.omittedToolPresentationCount, 5 + 2);
});
