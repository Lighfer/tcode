import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { ApiClient, ApiRequestInit } from "@tcode/shared";
import type { WireConversationRow } from "@tcode/shared/tcode-protocol-v4";
import {
  ConversationShareClientError,
  ConversationShareHttpClient,
} from "../src/conversation-share/conversationShareHttpClient.js";
import { ConversationShareServiceError } from "../src/conversation-share/conversationShare.js";
import { ConversationShareService } from "../src/conversation-share/conversationShareService.js";
import type { ServiceLogger } from "../src/logger/serviceLogger.js";
import { ConversationShareMockApiClient } from "./helpers/conversationShareMockApiClient.js";

const SILENT_LOGGER: ServiceLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
const NOW = 1_760_000_000_000;

function createRows(): WireConversationRow[] {
  return [
    {
      rowId: 1,
      turnId: "turn-1",
      productTurnId: "pt-1",
      entityId: "th-1",
      createdAt: NOW,
      createdAtSeq: 1,
      kind: "turnHeader",
      origin: "userInput",
      executionKind: "agent",
      state: "completedSuccess",
      startedAt: NOW,
      endedAt: NOW,
    },
    {
      rowId: 2,
      turnId: "turn-1",
      productTurnId: "pt-1",
      entityId: "u-1",
      createdAt: NOW,
      createdAtSeq: 2,
      kind: "userInput",
      origin: "realUser",
      text: "请生成报告",
    },
    {
      rowId: 3,
      turnId: "turn-1",
      productTurnId: "pt-1",
      entityId: "a-1",
      createdAt: NOW,
      createdAtSeq: 3,
      kind: "assistantText",
      text: "已生成 [report.pdf](/repo/demo/report.pdf)。",
      state: "complete",
    },
  ];
}

function rejectionResponse(input: {
  status: number;
  code: number;
  msg: string;
  requestId?: string;
  rejection?: Record<string, unknown>;
}): Response {
  return new Response(
    JSON.stringify({
      code: input.code,
      success: false,
      msg: input.msg,
      ...(input.requestId ? { logid: input.requestId } : {}),
      ...(input.rejection ? { data: input.rejection } : {}),
    }),
    {
      status: input.status,
      headers: {
        "content-type": "application/json",
        ...(input.requestId ? { "x-request-id": input.requestId } : {}),
      },
    },
  );
}

async function createHarness(
  t: TestContext,
  intercept?: (
    path: string,
    init: ApiRequestInit | undefined,
    fallback: () => Promise<Response>,
  ) => Promise<Response>,
) {
  const dir = await mkdtemp(join(tmpdir(), "tcode-share-rejection-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mockApi = new ConversationShareMockApiClient({
    now: () => NOW,
    ttlMs: 86_400_000,
    shareBaseUrl: "http://hub.local/cn/share",
  });
  const apiClient: ApiClient = {
    request(input, init) {
      const path = new URL(String(input)).pathname;
      return intercept
        ? intercept(path, init, () => mockApi.request(input, init))
        : mockApi.request(input, init);
    },
  };
  const httpClient = new ConversationShareHttpClient({
    apiClient,
    baseUrl: "http://hub.local/api/v1",
    tokenProvider: async () => "device-token-abc",
  });
  const rows = createRows();
  const artifactSource = {
    async stat(input: { ref: string }) {
      return { canonicalPath: input.ref, size: PDF_BYTES.byteLength };
    },
    async read(input: { ref: string }) {
      return { bytes: PDF_BYTES, canonicalPath: input.ref };
    },
  };
  return new ConversationShareService({
    tcodeAgentService: {
      async conversationRowsRangeV4() {
        return {
          atLogEpoch: "epoch-1",
          atRevision: 3,
          hasMore: false,
          rows,
        };
      },
    } as never,
    client: httpClient,
    artifactSource,
    tcodeSessionService: {} as never,
    conversationWorkspaceRoot: join(dir, "conversations"),
    shareWebUrl: "http://hub.local/cn/share",
    now: () => NOW,
    logger: SILENT_LOGGER,
  });
}

function publishInput() {
  return {
    workspacePath: "/repo/demo",
    sessionId: "session-1",
    title: "报告分享",
    accessMode: "public_readonly" as const,
    selection: { kind: "productTurns" as const, productTurnIds: ["pt-1"] },
    disclosureAcceptedAt: NOW,
    clientRequestId: "client-req-1",
  };
}

test("Hub 结构化拒绝映射为问题文件、轮次与实际/上限，并保留 requestId 与规则", async (t) => {
  const service = await createHarness(t, async (path, init, fallback) => {
    if (path.endsWith("/shares/preparations") && init?.method === "POST") {
      return rejectionResponse({
        status: 422,
        code: 3205,
        msg: "artifact exceeds limit",
        requestId: "hub-req-42",
        rejection: {
          rule: "artifact_size_limit",
          artifact_id: "share-artifact-1",
          actual: 5_000_000,
          limit: 1_000_000,
          next_step: "deselect_turn",
          retryable: false,
        },
      });
    }
    return fallback();
  });

  await assert.rejects(service.publish(publishInput(), "op-1"), (error: unknown) => {
    assert.ok(error instanceof ConversationShareServiceError);
    assert.equal(error.kind, "invalid_conversation");
    assert.equal(error.status, 422);
    assert.equal(error.code, 3205);
    assert.equal(error.requestId, "hub-req-42");
    assert.match(error.clientRequestId ?? "", /^[A-Za-z0-9._:-]{1,128}$/u);
    assert.deepEqual(error.rejection, {
      rule: "artifact_size_limit",
      artifact_id: "share-artifact-1",
      actual: 5_000_000,
      limit: 1_000_000,
      next_step: "deselect_turn",
      retryable: false,
    });
    assert.equal(error.issues?.length, 1);
    assert.deepEqual(error.issues?.[0], {
      code: "artifact_size_limit",
      scope: "artifact",
      phase: "collecting",
      productTurnId: "pt-1",
      turnOrdinal: 1,
      artifactDisplayName: "report.pdf",
      artifactType: "pdf",
      extension: "pdf",
      mimeType: "application/pdf",
      actual: 5_000_000,
      limit: 1_000_000,
    });
    assert.equal(error.details?.rejection?.rule, "artifact_size_limit");
    return true;
  });
});

test("Hub 拒绝仅给出行坐标时按公开轮次换回本地轮次", async (t) => {
  const service = await createHarness(t, async (path, init, fallback) => {
    if (path.endsWith("/shares/preparations") && init?.method === "POST") {
      return rejectionResponse({
        status: 400,
        code: 3205,
        msg: "unsupported row",
        requestId: "hub-row-req",
        rejection: {
          rule: "unknown_row_kind",
          row_index: 0,
          row_kind: "turnHeader",
          next_step: "update_client",
          retryable: false,
        },
      });
    }
    return fallback();
  });

  await assert.rejects(service.publish(publishInput(), "op-row"), (error: unknown) => {
    assert.ok(error instanceof ConversationShareServiceError);
    assert.equal(error.issues?.length, 1);
    assert.equal(error.issues?.[0]?.code, "unsupported_content");
    assert.equal(error.issues?.[0]?.scope, "turn");
    assert.equal(error.issues?.[0]?.productTurnId, "pt-1");
    assert.equal(error.issues?.[0]?.turnOrdinal, 1);
    assert.equal(error.rejection?.row_index, 0);
    assert.equal(error.rejection?.next_step, "update_client");
    return true;
  });
});

test("旧 Hub 缺少 rejection 时按当前上传文件降级定位，不升级为服务故障", async (t) => {
  const service = await createHarness(t, async (path, init, fallback) => {
    if (path.endsWith("/artifacts") && init?.method === "POST") {
      return rejectionResponse({
        status: 422,
        code: 3205,
        msg: "invalid artifact",
        requestId: "old-hub-req",
      });
    }
    return fallback();
  });

  await assert.rejects(service.publish(publishInput(), "op-old-upload"), (error: unknown) => {
    assert.ok(error instanceof ConversationShareServiceError);
    assert.equal(error.kind, "invalid_conversation");
    assert.equal(error.status, 422);
    assert.equal(error.code, 3205);
    assert.equal(error.requestId, "old-hub-req");
    assert.equal(error.rejection, undefined);
    assert.equal(error.issues?.length, 1);
    assert.equal(error.issues?.[0]?.code, "artifact_upload_rejected");
    assert.equal(error.issues?.[0]?.phase, "uploading");
    assert.equal(error.issues?.[0]?.productTurnId, "pt-1");
    assert.equal(error.issues?.[0]?.turnOrdinal, 1);
    assert.equal(error.issues?.[0]?.artifactDisplayName, "report.pdf");
    return true;
  });
});

test("旧 Hub confirm 拒绝没有文件或轮次定位时保留原客户端错误", async (t) => {
  const service = await createHarness(t, async (path, init, fallback) => {
    if (path.endsWith("/confirm") && init?.method === "POST") {
      return rejectionResponse({
        status: 422,
        code: 3205,
        msg: "invalid shared conversation",
        requestId: "confirm-req",
      });
    }
    return fallback();
  });

  await assert.rejects(service.publish(publishInput(), "op-old-confirm"), (error: unknown) => {
    assert.ok(error instanceof ConversationShareClientError);
    assert.equal(error instanceof ConversationShareServiceError, false);
    assert.equal(error.kind, "invalid_conversation");
    assert.equal(error.status, 422);
    assert.equal(error.code, 3205);
    assert.equal(error.requestId, "confirm-req");
    assert.equal(error.details?.rejection, undefined);
    return true;
  });
});
