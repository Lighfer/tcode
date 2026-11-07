import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_TOOL_BUDGET_THRESHOLD_PERCENT,
  MIN_TOOL_BUDGET_THRESHOLD_PERCENT,
  assessToolDefinitionBudget,
  normalizeToolBudgetThresholdPercent,
  readToolBudgetThresholdPercent,
  summarizeToolDefinitions,
  writeToolBudgetThresholdPercent,
} from "../src/settings/toolDefinitionBudget.js";

// 规格约定的默认阈值：测试里写成字面量，避免实现改动常量时断言跟着一起变。
const DEFAULT_THRESHOLD_PERCENT = 30;

interface MemoryStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function createMemoryStorage(initial: Record<string, string> = {}): MemoryStorageLike & {
  entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

test("汇总只累加已测得体量的服务器，并记录尚未测得的服务器数量", () => {
  const summary = summarizeToolDefinitions([
    { toolCount: 12, toolDefinitionTokens: 3_000 },
    { toolCount: 5, toolDefinitionTokens: 1_200 },
    // 旧版 CLI 或尚未取得工具表：有工具数但没有体量，不能按 0 累加。
    { toolCount: 7 },
  ]);

  assert.deepEqual(summary, {
    measuredServerCount: 2,
    unmeasuredServerCount: 1,
    toolCount: 17,
    tokens: 4_200,
  });
});

test("没有任何已测得体量时汇总返回 null，界面不显示体量", () => {
  assert.equal(summarizeToolDefinitions([]), null);
  assert.equal(summarizeToolDefinitions([{ toolCount: 3 }, {}]), null);
});

test("没有工具的服务器不算作尚未测得", () => {
  const summary = summarizeToolDefinitions([
    { toolCount: 4, toolDefinitionTokens: 800 },
    { toolCount: 0 },
  ]);

  assert.equal(summary?.unmeasuredServerCount, 0);
  assert.equal(summary?.toolCount, 4);
});

test("占比达到阈值判定为超出，低于阈值不提示", () => {
  const below = assessToolDefinitionBudget({
    tokens: 29_999,
    contextWindow: 100_000,
    thresholdPercent: 30,
  });
  const reached = assessToolDefinitionBudget({
    tokens: 30_000,
    contextWindow: 100_000,
    thresholdPercent: 30,
  });

  assert.equal(below?.exceeds, false);
  assert.equal(reached?.exceeds, true);
  assert.equal(reached?.percent, 30);
});

test("占比保留一位小数", () => {
  const assessment = assessToolDefinitionBudget({
    tokens: 12_345,
    contextWindow: 200_000,
    thresholdPercent: 30,
  });

  assert.equal(assessment?.percent, 6.2);
});

test("上下文窗口未知或体量为 0 时不给出占比判断", () => {
  const base = { tokens: 5_000, thresholdPercent: 30 };

  assert.equal(assessToolDefinitionBudget({ ...base, contextWindow: null }), null);
  assert.equal(assessToolDefinitionBudget({ ...base, contextWindow: undefined }), null);
  assert.equal(assessToolDefinitionBudget({ ...base, contextWindow: 0 }), null);
  assert.equal(assessToolDefinitionBudget({ ...base, contextWindow: Number.NaN }), null);
  assert.equal(
    assessToolDefinitionBudget({ tokens: 0, contextWindow: 100_000, thresholdPercent: 30 }),
    null,
  );
});

test("阈值：非法输入回落默认值，越界值收敛到允许范围，小数取整", () => {
  assert.equal(normalizeToolBudgetThresholdPercent("abc"), DEFAULT_THRESHOLD_PERCENT);
  assert.equal(normalizeToolBudgetThresholdPercent(undefined), DEFAULT_THRESHOLD_PERCENT);
  assert.equal(normalizeToolBudgetThresholdPercent(Number.NaN), DEFAULT_THRESHOLD_PERCENT);
  assert.equal(normalizeToolBudgetThresholdPercent(1), MIN_TOOL_BUDGET_THRESHOLD_PERCENT);
  assert.equal(normalizeToolBudgetThresholdPercent(500), MAX_TOOL_BUDGET_THRESHOLD_PERCENT);
  assert.equal(normalizeToolBudgetThresholdPercent("45"), 45);
  assert.equal(normalizeToolBudgetThresholdPercent(32.6), 33);
});

test("阈值默认值为 30%，允许范围为 5% 到 90%", () => {
  assert.equal(DEFAULT_THRESHOLD_PERCENT, 30);
  assert.equal(MIN_TOOL_BUDGET_THRESHOLD_PERCENT, 5);
  assert.equal(MAX_TOOL_BUDGET_THRESHOLD_PERCENT, 90);
});

test("阈值读写：保存后再读取得到同一数值，存储中没有记录时使用默认值", () => {
  const storage = createMemoryStorage();

  assert.equal(readToolBudgetThresholdPercent(storage), DEFAULT_THRESHOLD_PERCENT);

  writeToolBudgetThresholdPercent(55, storage);

  assert.equal(readToolBudgetThresholdPercent(storage), 55);
});

test("阈值读写：存储中的脏数据回落默认值，存储抛错时不向外抛出", () => {
  const dirty = createMemoryStorage();
  dirty.setItem("tcode:toolDefinitionBudget:v1", "not-a-number");
  assert.equal(readToolBudgetThresholdPercent(dirty), DEFAULT_THRESHOLD_PERCENT);

  const broken: MemoryStorageLike = {
    getItem: () => {
      throw new Error("storage disabled");
    },
    setItem: () => {
      throw new Error("quota exceeded");
    },
  };
  assert.equal(readToolBudgetThresholdPercent(broken), DEFAULT_THRESHOLD_PERCENT);
  assert.doesNotThrow(() => writeToolBudgetThresholdPercent(40, broken));
});
