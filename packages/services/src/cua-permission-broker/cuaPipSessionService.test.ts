import assert from "node:assert/strict";
import test from "node:test";

import type { ServiceLogger } from "../logger/serviceLogger.js";
import { createCuaPipSessionService } from "./cuaPipSessionService.js";

type LogLevel = "debug" | "info" | "warn" | "error";

/** 记录每个级别收到的消息文本，用来断言哪些丢弃只写 debug、哪些仍然 warn。 */
function createRecordingLogger() {
  const messages: Record<LogLevel, string[]> = { debug: [], info: [], warn: [], error: [] };
  const record =
    (level: LogLevel) =>
    (_traceId: unknown, ...args: unknown[]) => {
      messages[level].push(String(args[0]));
    };
  const logger: ServiceLogger = {
    debug: record("debug"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
  };
  return { logger, messages };
}

const FOCUS_EVENT = {
  kind: "focus-changed",
  sessionId: null,
  revision: 1,
  sourceWindowId: "window-1",
} as const;

const TURN_STARTED_EVENT = {
  kind: "turn-started",
  sessionId: "session-1",
  turnId: "turn-1",
  sequenceNumber: 1,
} as const;

test("电脑控制未启用：焦点变化与生命周期事件都不产生 warn，只写 debug", async () => {
  const { logger, messages } = createRecordingLogger();
  const service = createCuaPipSessionService({
    enabled: false,
    resolveCredentials: async () => undefined,
    logger,
  });

  await service.publishFocus(FOCUS_EVENT);
  await service.publishLifecycle(TURN_STARTED_EVENT);
  service.dispose();

  assert.deepEqual(messages.warn, []);
  assert.equal(messages.debug.length, 2);
  assert.ok(messages.debug.every((message) => message.includes("event delivery dropped")));
});

test("电脑控制已启用但凭据不可用：焦点变化只写 debug，生命周期事件仍然 warn", async () => {
  const { logger, messages } = createRecordingLogger();
  const service = createCuaPipSessionService({
    enabled: true,
    resolveCredentials: async () => undefined,
    logger,
  });

  await service.publishFocus(FOCUS_EVENT);
  assert.deepEqual(messages.warn, []);
  assert.equal(messages.debug.length, 1);

  await service.publishLifecycle(TURN_STARTED_EVENT);
  // 丢失的 turn-started 会让 PiP 停在上一轮的完成态，这条诊断必须保留在生产日志里。
  assert.deepEqual(messages.warn, ["[cua-pip-session] event delivery skipped"]);

  // 释放服务以取消补发重试定时器，避免测试进程被它拖住。
  service.dispose();
});
