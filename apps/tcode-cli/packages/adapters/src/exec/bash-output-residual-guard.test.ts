import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BashOutputResidualGuard,
  type ResidualOutputProbe,
  type ResidualOutputTarget,
} from "./bash-output-residual-guard.js";

interface LogRecord {
  level: "warn" | "error";
  message: string;
  context?: Record<string, unknown>;
}

function createRecorder() {
  const records: LogRecord[] = [];
  return {
    records,
    logger: {
      warn(message: string, context?: Record<string, unknown>) {
        records.push({ level: "warn", message, ...(context ? { context } : {}) });
      },
      error(message: string, _error?: Error, context?: Record<string, unknown>) {
        records.push({ level: "error", message, ...(context ? { context } : {}) });
      },
    },
  };
}

/** 按顺序返回预设的文件大小，用完后一直返回最后一个值。 */
function scriptedProbe(sizes: number[], options: { delayMs?: number; failFrom?: number } = {}) {
  const state = { calls: 0, closed: 0, concurrent: 0, maxConcurrent: 0 };
  const probe: ResidualOutputProbe = {
    async size() {
      const index = state.calls;
      state.calls += 1;
      state.concurrent += 1;
      state.maxConcurrent = Math.max(state.maxConcurrent, state.concurrent);
      try {
        if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
        if (options.failFrom !== undefined && index >= options.failFrom) {
          throw Object.assign(new Error("EBADF: bad file descriptor, fstat"), { code: "EBADF" });
        }
        return sizes[Math.min(index, sizes.length - 1)]!;
      } finally {
        state.concurrent -= 1;
      }
    },
    async close() {
      state.closed += 1;
    },
  };
  return { probe, state };
}

function createTarget(
  sizes: number[],
  overrides: Partial<ResidualOutputTarget> & {
    probeOptions?: { delayMs?: number; failFrom?: number };
  } = {},
) {
  const { probeOptions, ...targetOverrides } = overrides;
  const { probe, state } = scriptedProbe(sizes, probeOptions);
  const events: string[] = [];
  const target: ResidualOutputTarget = {
    limitBytes: 400,
    path: "/tmp/tcode-exec/session/chatcmpl-tool-0f3a-stdout.log",
    pid: 4321,
    ...targetOverrides,
    probe,
    terminate: () => {
      events.push("terminate");
    },
    release: () => {
      events.push("release");
    },
  };
  return { target, state, events };
}

async function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail("等待条件超时");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const FAST = { intervalMs: 5, idleReleaseMs: 60 };

test("超限且仍在增长：只终止一次，文件停止增长后空闲释放", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, state, events } = createTarget([100, 300, 500]);

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["terminate", "release"]);
  assert.equal(state.closed, 1);
  assert.equal(guard.activeCount, 0);
  assert.equal(records.length, 1);
  assert.equal(records[0]?.level, "warn");
  assert.equal(records[0]?.context?.event, "execution.bash.output_residual.limit_exceeded");
  assert.equal(records[0]?.context?.pid, 4321);
  assert.equal(records[0]?.context?.bytes, 500);
  assert.equal(records[0]?.context?.limitBytes, 400);
  assert.equal(records[0]?.context?.path, target.path);
  assert.equal(records[0]?.context?.attempt, 1);
});

test("终止后仍在增长：再终止一次，仍增长则写 error 并停止采样", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, state, events } = createTarget([100, 500, 600, 700, 800, 900]);

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["terminate", "terminate", "release"]);
  assert.equal(state.closed, 1);
  assert.deepEqual(
    records.map((record) => [record.level, record.context?.event, record.context?.attempt]),
    [
      ["warn", "execution.bash.output_residual.limit_exceeded", 1],
      ["warn", "execution.bash.output_residual.limit_exceeded", 2],
      ["error", "execution.bash.output_residual.unkillable", undefined],
    ],
  );
  const unkillable = records[2]?.context;
  assert.equal(unkillable?.pid, 4321);
  assert.equal(unkillable?.bytes, 900);
  assert.equal(unkillable?.limitBytes, 400);
  assert.equal(unkillable?.path, target.path);
  assert.equal(unkillable?.terminations, 2);

  const callsAtStop = state.calls;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(state.calls, callsAtStop, "结束看守后不应再读取文件大小");
});

test("文件已超限但没有继续增长：不终止，空闲后释放", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, events } = createTarget([500, 500, 500]);

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["release"]);
  assert.deepEqual(records, []);
});

test("文件未超限：只观察，不终止任何进程", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, events } = createTarget([10, 20, 30, 30]);

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["release"]);
  assert.deepEqual(records, []);
});

test("读取大小失败：记录 warn 并释放，不终止", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, state, events } = createTarget([100], { probeOptions: { failFrom: 1 } });

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["release"]);
  assert.equal(state.closed, 1);
  assert.equal(records.length, 1);
  assert.equal(records[0]?.level, "warn");
  assert.equal(records[0]?.context?.event, "execution.bash.output_residual.read_failed");
  assert.equal(records[0]?.context?.pid, 4321);
  assert.equal(records[0]?.context?.path, target.path);
  assert.equal(records[0]?.context?.error, "EBADF: bad file descriptor, fstat");
});

test("close() 释放全部看守，不终止，之后不再采样", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, intervalMs: 5, idleReleaseMs: 60_000 });
  const first = createTarget([10, 20, 30]);
  const second = createTarget([10, 20, 30], { pid: 4322 });

  guard.watch(first.target);
  guard.watch(second.target);
  await waitFor(() => first.state.calls >= 2 && second.state.calls >= 2);
  assert.equal(guard.activeCount, 2);

  await guard.close();

  assert.deepEqual(first.events, ["release"]);
  assert.deepEqual(second.events, ["release"]);
  assert.equal(first.state.closed, 1);
  assert.equal(second.state.closed, 1);
  assert.equal(guard.activeCount, 0);
  const callsAtClose = first.state.calls + second.state.calls;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(first.state.calls + second.state.calls, callsAtClose);
  assert.deepEqual(records, []);
});

test("close() 之后才交接的目标立即释放，不遗留句柄", async () => {
  const guard = new BashOutputResidualGuard({ ...FAST });
  await guard.close();
  const { target, state, events } = createTarget([10]);

  guard.watch(target);
  await waitFor(() => state.closed === 1);

  assert.deepEqual(events, ["release"]);
  assert.equal(state.calls, 0);
  assert.equal(guard.activeCount, 0);
});

test("读取没有返回时不发起新的采样", async () => {
  const guard = new BashOutputResidualGuard({ intervalMs: 5, idleReleaseMs: 60_000 });
  const { target, state } = createTarget([10], { probeOptions: { delayMs: 30 } });

  guard.watch(target);
  await waitFor(() => state.calls >= 3);
  await guard.close();

  assert.equal(state.maxConcurrent, 1);
});

test("移交时已经终止过一次：仍在增长只再终止一次，随后写 error", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, events } = createTarget([500, 600, 700, 800], { terminationsIssued: 1 });

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["terminate", "release"]);
  assert.deepEqual(
    records.map((record) => [record.level, record.context?.event]),
    [
      ["warn", "execution.bash.output_residual.limit_exceeded"],
      ["error", "execution.bash.output_residual.unkillable"],
    ],
  );
  assert.equal(records[0]?.context?.attempt, 2);
  assert.equal(records[1]?.context?.terminations, 2);
});

test("终止回调抛错：记录 warn，仍按次数继续核实", async () => {
  const { logger, records } = createRecorder();
  const guard = new BashOutputResidualGuard({ logger, ...FAST });
  const { target, events } = createTarget([100, 500, 600, 700, 800, 900]);
  target.terminate = () => {
    events.push("terminate");
    throw new Error("TerminateJobObject denied");
  };

  guard.watch(target);
  await waitFor(() => events.includes("release"));

  assert.deepEqual(events, ["terminate", "terminate", "release"]);
  const failures = records.filter(
    (record) => record.context?.event === "execution.bash.output_residual.terminate_failed",
  );
  assert.equal(failures.length, 2);
  assert.equal(failures[0]?.context?.error, "TerminateJobObject denied");
  assert.equal(failures[0]?.context?.pid, 4321);
  assert.equal(
    records.at(-1)?.context?.event,
    "execution.bash.output_residual.unkillable",
    "终止次数用尽后仍然要写 error",
  );
});
