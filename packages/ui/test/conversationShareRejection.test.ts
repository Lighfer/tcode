import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConversationShareConfirmationDock } from "../src/v4/ConversationShareConfirmationDock.js";
import {
  conversationShareErrorRequiresChange,
  formatConversationShareIssueValues,
  getConversationShareErrorDetails,
  resolveConversationShareIssueMessageId,
  resolveConversationSharePublishErrorMessageId,
} from "../src/lib/conversationShareError.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";

test("UI 错误映射解析结构化 rejection，并容忍未知字段与旧 Hub 缺字段", () => {
  const details = getConversationShareErrorDetails({
    name: "ConversationShareServiceError",
    kind: "invalid_conversation",
    code: 3205,
    status: 422,
    requestId: "hub-req-1",
    clientRequestId: "client-req-1",
    details: {
      rejection: {
        rule: "artifact_size_limit",
        artifact_id: "share-artifact-1",
        product_turn_id: "share-product-turn-1",
        actual: 2 * 1024 * 1024,
        limit: 1024 * 1024,
        next_step: "deselect_turn",
        retryable: false,
        future_field: "ignored",
      },
      issues: [
        {
          code: "artifact_size_limit",
          scope: "artifact",
          productTurnId: "pt-1",
          turnOrdinal: 1,
          artifactDisplayName: "report.pdf",
          artifactType: "pdf",
          actual: 2 * 1024 * 1024,
          limit: 1024 * 1024,
        },
      ],
      issueCount: 1,
    },
  });
  assert.equal(details.rejection?.rule, "artifact_size_limit");
  assert.equal(details.rejection?.artifact_id, "share-artifact-1");
  assert.equal(details.rejection?.product_turn_id, "share-product-turn-1");
  assert.equal(details.rejection?.next_step, "deselect_turn");
  assert.equal(details.rejection?.retryable, false);
  assert.equal(details.requestId, "hub-req-1");
  assert.equal(details.clientRequestId, "client-req-1");

  const legacy = getConversationShareErrorDetails({
    name: "ConversationShareClientError",
    kind: "invalid_conversation",
    code: 3205,
    status: 422,
  });
  assert.equal(legacy.rejection, undefined);
  assert.equal(legacy.code, 3205);
  assert.equal(conversationShareErrorRequiresChange(legacy.code, legacy.rejection), true);

  const unknownNextStep = getConversationShareErrorDetails({
    details: {
      rejection: {
        rule: "artifact_upload_missing",
        next_step: "some_future_action",
        retryable: true,
      },
    },
  });
  assert.equal(unknownNextStep.rejection?.rule, "artifact_upload_missing");
  assert.equal(unknownNextStep.rejection?.next_step, undefined);
  assert.equal(unknownNextStep.rejection?.retryable, true);

  const invalidRule = getConversationShareErrorDetails({
    details: { rejection: { rule: "Not A Rule" } },
  });
  assert.equal(invalidRule.rejection, undefined);
});

test("UI 重试分类优先采用 rejection 的 retryable/next_step，旧错误码继续降级", () => {
  assert.equal(conversationShareErrorRequiresChange(3205, undefined), true);
  assert.equal(conversationShareErrorRequiresChange(3210, undefined), false);
  assert.equal(
    conversationShareErrorRequiresChange(3210, {
      rule: "artifact_size_limit",
      retryable: false,
    }),
    true,
  );
  assert.equal(
    conversationShareErrorRequiresChange(3205, {
      rule: "artifact_upload_missing",
      next_step: "retry",
      retryable: true,
    }),
    false,
  );
  assert.equal(
    conversationShareErrorRequiresChange(3210, {
      rule: "artifact_size_limit",
      next_step: "check_file",
    }),
    true,
  );
  assert.equal(
    conversationShareErrorRequiresChange(undefined, {
      rule: "safety_rejected_artifact",
      next_step: "adjust_selection",
    }),
    true,
  );
  assert.equal(conversationShareErrorRequiresChange(undefined, { rule: "unknown_rule" }), false);
});

test("UI 问题详情格式化为轮次、文件名与大小上限，限流文案带秒数", () => {
  const issue = {
    code: "artifact_size_limit" as const,
    scope: "artifact" as const,
    productTurnId: "pt-1",
    turnOrdinal: 2,
    artifactDisplayName: "report.pdf",
    artifactType: "pdf",
    extension: "pdf",
    mimeType: "application/pdf",
    actual: 2 * 1024 * 1024,
    limit: 1024 * 1024,
  };
  assert.equal(
    resolveConversationShareIssueMessageId(issue),
    "conversationShare.issue.artifactSizeLimit",
  );
  const values = formatConversationShareIssueValues(issue, "zh-CN");
  assert.equal(values.turnOrdinal, 2);
  assert.equal(values.artifactDisplayName, "report.pdf");
  assert.equal(values.actual, "2.0 MB");
  assert.equal(values.limit, "1.0 MB");

  const error = {
    kind: "rate_limited",
    status: 429,
    details: { retryAfterMs: 12_000 },
  };
  assert.equal(
    resolveConversationSharePublishErrorMessageId(error),
    "conversationShare.error.rateLimitedWait",
  );
  assert.equal(getConversationShareErrorDetails(error).retryAfterMs, 12_000);
});

function renderDock(error: Record<string, unknown>) {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(ConversationShareConfirmationDock, {
        selectedCount: 1,
        totalCount: 1,
        title: "报告分享",
        onCancel: () => {},
        onEditSelection: () => {},
        onConfirm: () => {},
        onDeselectTurn: () => {},
        onDismissError: () => {},
        error: error as never,
      }),
    ),
  );
}

test("确认浮窗展示问题文件、轮次、取消该轮入口，并禁用确定性拒绝的重复尝试", () => {
  const markup = renderDock({
    issues: [
      {
        code: "artifact_size_limit",
        scope: "artifact",
        productTurnId: "pt-1",
        turnOrdinal: 1,
        artifactDisplayName: "report.pdf",
        artifactType: "pdf",
        actual: 2 * 1024 * 1024,
        limit: 1024 * 1024,
      },
      {
        code: "unsupported_content",
        scope: "turn",
        productTurnId: "pt-1",
        turnOrdinal: 1,
      },
    ],
    issueCount: 2,
    code: 3205,
    status: 422,
    rejection: {
      rule: "artifact_size_limit",
      artifact_id: "share-artifact-1",
      product_turn_id: "share-product-turn-1",
      next_step: "deselect_turn",
      retryable: false,
    },
  });
  assert.match(markup, /第 1 轮/u);
  assert.match(markup, /report\.pdf/u);
  assert.match(markup, /取消选择此轮/u);
  assert.match(markup, /data-testid="conversation-share-issue-deselect"/u);
  assert.match(markup, /取消有问题的轮次或调整选择后，可重新生成链接/u);
  assert.match(markup, /<button[^>]*\bdisabled=""[^>]*data-testid="conversation-share-confirm"/u);
});

test("确认浮窗对可重试拒绝保留重试按钮，限流提示展示等待秒数", () => {
  const retryMarkup = renderDock({
    issues: [
      {
        code: "artifact_upload_missing",
        scope: "artifact",
        artifactDisplayName: "report.pdf",
      },
    ],
    issueCount: 1,
    code: 3210,
    status: 409,
    rejection: {
      rule: "artifact_upload_missing",
      next_step: "retry",
      retryable: true,
    },
  });
  assert.match(retryMarkup, /内容需要调整后再发布/u);
  const retryButton = retryMarkup.match(
    /<button[^>]*data-testid="conversation-share-confirm"[^>]*>/u,
  )?.[0];
  assert.ok(retryButton);
  assert.doesNotMatch(retryButton, /\bdisabled=/u);

  const rateLimitedMarkup = renderDock({
    issues: [
      {
        code: "rate_limited",
        scope: "transport",
        phase: "collecting",
      },
    ],
    issueCount: 1,
    code: 3002,
    status: 429,
    messageId: "conversationShare.error.rateLimitedWait",
    retryAfterSeconds: 12,
  });
  assert.match(rateLimitedMarkup, /请 12 秒后重试/u);
});
