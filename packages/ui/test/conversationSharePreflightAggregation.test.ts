import assert from "node:assert/strict";
import test from "node:test";
import type { ConversationShareTurnPreflightResult } from "@tcode/services";
import { aggregateConversationShareBlockingIssues } from "../src/v4/conversationSharePreflightCache.js";

function entry(
  productTurnId: string,
  overrides: Partial<ConversationShareTurnPreflightResult> = {},
): ConversationShareTurnPreflightResult {
  return {
    productTurnId,
    blockingIssues: [],
    skippableWarnings: [],
    deferredIssues: [],
    ...overrides,
  };
}

test("预检聚合跨轮按 key 去重文件预算，只统计当前选中轮", () => {
  const sharedItem = { key: "shared", bytes: 600 };
  const budget = { items: [sharedItem], countLimit: 1, bytesLimit: 1_000 };
  const first = entry("pt-1", { artifactBudget: budget });
  const second = entry("pt-2", { artifactBudget: budget });

  assert.deepEqual(aggregateConversationShareBlockingIssues([first, second]), []);
  assert.deepEqual(aggregateConversationShareBlockingIssues([second]), []);
});

test("预检聚合在取消一轮后重算数量与总大小上限，不沿用整组阻断", () => {
  const first = entry("pt-1", {
    artifactBudget: {
      items: [{ key: "one", bytes: 600 }],
      countLimit: 1,
      bytesLimit: 1_000,
    },
  });
  const second = entry("pt-2", {
    artifactBudget: {
      items: [{ key: "two", bytes: 600 }],
      countLimit: 1,
      bytesLimit: 1_000,
    },
  });

  const both = aggregateConversationShareBlockingIssues([first, second]);
  assert.deepEqual(
    both.filter(
      (issue) =>
        issue.code === "artifact_count_limit" || issue.code === "artifact_total_size_limit",
    ),
    [
      { code: "artifact_count_limit", scope: "conversation", actual: 2, limit: 1 },
      { code: "artifact_total_size_limit", scope: "conversation", actual: 1_200, limit: 1_000 },
    ],
  );
  assert.equal(
    aggregateConversationShareBlockingIssues([second]).some(
      (issue) =>
        issue.code === "artifact_count_limit" || issue.code === "artifact_total_size_limit",
    ),
    false,
  );
});

test("预检聚合丢弃旧缓存里的整批超限，但旧 Host 无预算时保留原问题", () => {
  const stale = entry("pt-1", {
    blockingIssues: [{ code: "artifact_count_limit", scope: "conversation", actual: 99, limit: 1 }],
    artifactBudget: {
      items: [{ key: "one", bytes: 100 }],
      countLimit: 10,
      bytesLimit: 1_000,
    },
  });
  assert.equal(
    aggregateConversationShareBlockingIssues([stale]).some(
      (issue) => issue.code === "artifact_count_limit",
    ),
    false,
  );

  const legacy = entry("pt-1", {
    blockingIssues: [{ code: "artifact_count_limit", scope: "conversation", actual: 99, limit: 1 }],
  });
  assert.deepEqual(aggregateConversationShareBlockingIssues([legacy]), [
    { code: "artifact_count_limit", scope: "conversation", actual: 99, limit: 1 },
  ]);
});

test("预检聚合继续按当前轮重算行数上限，并保留单轮定位问题", () => {
  const first = entry("pt-1", {
    rowBudget: { count: 7, limit: 10 },
    blockingIssues: [
      {
        code: "artifact_size_limit",
        scope: "artifact",
        productTurnId: "pt-1",
        turnOrdinal: 1,
        artifactDisplayName: "big.pdf",
        actual: 2_000,
        limit: 1_000,
      },
    ],
  });
  const second = entry("pt-2", { rowBudget: { count: 6, limit: 10 } });
  const both = aggregateConversationShareBlockingIssues([first, second]);
  assert.ok(both.some((issue) => issue.code === "rows_limit" && issue.actual === 13));
  assert.ok(
    both.some(
      (issue) =>
        issue.code === "artifact_size_limit" &&
        issue.productTurnId === "pt-1" &&
        issue.artifactDisplayName === "big.pdf",
    ),
  );
  const secondOnly = aggregateConversationShareBlockingIssues([second]);
  assert.equal(
    secondOnly.some((issue) => issue.code === "rows_limit" || issue.code === "artifact_size_limit"),
    false,
  );
});
