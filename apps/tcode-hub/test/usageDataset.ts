import type { TerminalSyncInput } from "../src/store/terminals.js";
import type { TestHub } from "./helpers.js";
import { terminalFixture } from "./terminalFixtures.js";
import { beijingTime, usageEvent, type StoredUsage } from "./usageFixtures.js";

const MODELS = [
  { providerId: "hub:alpha", modelId: "model-a" },
  { providerId: "hub:alpha", modelId: "model-b" },
  { providerId: "hub:beta", modelId: "model-a" },
  { providerId: "hub:beta", modelId: "model-c" },
] as const;
const STATUSES = ["completed", "completed", "error", "cancelled"] as const;

/** 四台终端覆盖三种平台、两个版本，用来检验分组与筛选。 */
export const USAGE_TERMINALS: readonly TerminalSyncInput[] = [
  terminalFixture(1, { platform: "win32", appVersion: "0.0.18" }),
  terminalFixture(2, { platform: "darwin", appVersion: "0.0.18" }),
  terminalFixture(3, { platform: "linux", appVersion: "0.0.17" }),
  terminalFixture(4, { platform: "win32", appVersion: "0.0.17" }),
];
/** 第三、第四台各 24 条，请求数并列，用来固定「并列时按分组键升序」；第一台另有 3 条边界事件。 */
const EVENTS_PER_TERMINAL = [30, 30, 24, 24] as const;

/**
 * 固定种子的 mulberry32 序列，保证每次运行得到同一份数据，且各取值（模型、状态等）分布均匀。
 * 线性同余加 `% modulo` 的低位周期很短，会让模型与状态只剩一两种取值，测不到分组与筛选。
 */
function createSequence(seed: number): (modulo: number) => number {
  let state = seed >>> 0;
  return (modulo) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296) * modulo);
  };
}

/** 北京时间 2024-03-01 至 2024-03-05 的混合数据，另含恰好落在日界上的边界事件。 */
export function buildUsageDataset(): StoredUsage[] {
  const next = createSequence(20_240_301);
  const rows: StoredUsage[] = [];
  let serial = 0;
  USAGE_TERMINALS.forEach((terminal, terminalIndex) => {
    for (let index = 0; index < EVENTS_PER_TERMINAL[terminalIndex]!; index += 1) {
      serial += 1;
      const model = MODELS[next(MODELS.length)]!;
      const status = STATUSES[next(STATUSES.length)]!;
      const inputTokens = next(5_000);
      const outputTokens = next(2_000);
      rows.push({
        terminal,
        event: usageEvent(serial, {
          ...model,
          status,
          startedAt:
            beijingTime("2024-03-01T00:00:00") + next(5 * 24 * 3_600_000 - 1) + (index % 2),
          durationMs: next(60_000),
          timeToFirstTokenMs: next(4) === 0 ? null : next(3_000),
          inputTokens,
          outputTokens,
          reasoningTokens: next(500),
          cacheReadTokens: next(900),
          cacheWriteTokens: next(300),
          totalTokens: inputTokens + outputTokens,
          retryCount: next(3),
        }),
      });
    }
  });
  const edge = (offset: number, label: string, at: string): StoredUsage => ({
    terminal: USAGE_TERMINALS[0]!,
    event: usageEvent(1_000 + offset, { eventId: `edge-${label}`, startedAt: beijingTime(at) }),
  });
  rows.push(
    edge(1, "range-start", "2024-03-03T00:00:00"),
    edge(2, "last-millisecond", "2024-03-03T23:59:59.999"),
    edge(3, "next-day-start", "2024-03-04T00:00:00"),
  );
  return rows;
}

/** 按终端分批（每批不超过 100 条）经正式入库接口写入。 */
export function ingestUsageDataset(testHub: TestHub, rows: readonly StoredUsage[]): void {
  for (const terminal of USAGE_TERMINALS) {
    const events = rows.filter((row) => row.terminal === terminal).map((row) => row.event);
    for (let start = 0; start < events.length; start += 100) {
      testHub.hub.usage.ingest({ terminal, events: events.slice(start, start + 100) }, "10.0.0.8");
    }
  }
}
