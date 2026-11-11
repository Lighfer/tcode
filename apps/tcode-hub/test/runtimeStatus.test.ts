import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { RequestStats } from "../src/http/requestStats.js";
import {
  formatRuntimeStatus,
  startRuntimeStatusReporter,
  type RuntimeStatus,
} from "../src/runtimeStatus.js";

const MIB = 1_048_576;

const SAMPLE: RuntimeStatus = {
  windowSeconds: 60,
  requests: {
    health: { ok: 12, failed: 0 },
    controlSync: { ok: 3_000, failed: 4 },
    usageUpload: { ok: 280, failed: 1 },
    other: 17,
  },
  waitingControlSyncs: 298,
  eventLoopDelayP99Ms: 12,
  eventLoopDelayMaxMs: 340,
  rssBytes: 245 * MIB + 123_456,
  databaseBytes: 474 * MIB,
  walBytes: 0,
};

async function waitUntil(condition: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 3_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`${label}：3 秒内没有满足`);
    await delay(5);
  }
}

describe("运行状态日志", () => {
  let directory: string;
  let databasePath: string;
  let stop: (() => void) | undefined;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "tcode-hub-status-"));
    databasePath = join(directory, "hub.sqlite");
    await writeFile(databasePath, Buffer.alloc(MIB));
  });

  afterEach(async () => {
    stop?.();
    stop = undefined;
    await rm(directory, { recursive: true, force: true });
  });

  it("格式化为一行中文状态，包含各类请求、等待数、事件循环延迟、内存与文件大小", () => {
    assert.equal(
      formatRuntimeStatus(SAMPLE),
      "运行状态（最近 60 秒）：健康检查 12 次成功、0 次非 2xx；控制同步 3000 次成功、4 次非 2xx；" +
        "用量上报 280 次成功、1 次非 2xx；其他请求 17 次；等待中的控制同步 298 个；" +
        "事件循环延迟 p99 12 ms、最大 340 ms；内存 RSS 245.1 MB；数据库 474.0 MB、WAL 0.0 MB",
    );
  });

  it("按间隔写出一行，取走窗口内的统计；没有请求时也照常写出", async () => {
    await writeFile(`${databasePath}-wal`, Buffer.alloc(2 * MIB));
    const stats = new RequestStats();
    for (let count = 0; count < 3; count += 1) stats.record("GET", "/healthz", 200);
    stats.record("POST", "/api/v1/client/control/sync", 503);
    const lines: string[] = [];

    stop = startRuntimeStatusReporter({
      requestStats: stats,
      waitingControlSyncs: () => 7,
      databasePath,
      intervalMs: 20,
      log: (line) => lines.push(line),
    });
    await waitUntil(() => lines.length >= 2, "写出两行状态");

    assert.match(lines[0]!, /健康检查 3 次成功、0 次非 2xx；控制同步 0 次成功、1 次非 2xx；/u);
    assert.match(lines[0]!, /等待中的控制同步 7 个；/u);
    assert.match(lines[0]!, /数据库 1\.0 MB、WAL 2\.0 MB$/u);
    assert.match(lines[1]!, /健康检查 0 次成功、0 次非 2xx；控制同步 0 次成功、0 次非 2xx；/u);
  });

  it("WAL 文件不存在时记为 0，停止后不再写出", async () => {
    const lines: string[] = [];

    stop = startRuntimeStatusReporter({
      requestStats: new RequestStats(),
      waitingControlSyncs: () => 0,
      databasePath,
      intervalMs: 20,
      log: (line) => lines.push(line),
    });
    await waitUntil(() => lines.length >= 1, "写出一行状态");
    assert.match(lines[0]!, /数据库 1\.0 MB、WAL 0\.0 MB$/u);

    stop();
    stop = undefined;
    await delay(60);
    const written = lines.length;
    await delay(80);
    assert.equal(lines.length, written);
  });

  it("事件循环被阻塞时，延迟最大值体现阻塞时长", async () => {
    const lines: string[] = [];

    stop = startRuntimeStatusReporter({
      requestStats: new RequestStats(),
      waitingControlSyncs: () => 0,
      databasePath,
      intervalMs: 300,
      log: (line) => lines.push(line),
    });
    await delay(60);
    const blockedUntil = performance.now() + 150;
    while (performance.now() < blockedUntil) {
      // 同步占用事件循环，模拟一次耗时的查询。
    }
    await waitUntil(() => lines.length >= 1, "写出一行状态");

    const maximum = Number(/最大 (\d+) ms/u.exec(lines[0]!)?.[1]);
    assert.ok(
      maximum >= 100,
      `阻塞 150 毫秒后最大延迟应不低于 100 毫秒，实际 ${maximum}：${lines[0]}`,
    );
  });

  it("读取状态失败只记录错误，下一轮继续写出", async () => {
    const errors = mock.method(console, "error", () => {});
    let calls = 0;
    const lines: string[] = [];
    try {
      stop = startRuntimeStatusReporter({
        requestStats: new RequestStats(),
        waitingControlSyncs: () => {
          calls += 1;
          if (calls === 1) throw new Error("读取等待数失败");
          return 0;
        },
        databasePath,
        intervalMs: 20,
        log: (line) => lines.push(line),
      });
      await waitUntil(() => lines.length >= 1, "失败后继续写出");

      assert.equal(errors.mock.callCount(), 1);
      const message = String(errors.mock.calls[0]!.arguments[0]);
      assert.match(message, /写入运行状态失败/u);
      assert.match(message, /读取等待数失败/u);
    } finally {
      errors.mock.restore();
    }
  });
});
