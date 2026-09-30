import assert from "node:assert/strict";
import test from "node:test";
import { TCODE_TELEMETRY_ENABLED } from "./env.js";
import {
  getCapturedTCodeAgentTelemetryEnv,
  readTCodeAgentTelemetryEnv,
  resetCapturedTCodeAgentTelemetryEnvForTest,
  sanitizeTCodeRuntimeEnv,
} from "./runtimeEnv.js";

const AMBIENT_OTLP_ENV = {
  OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.example.invalid",
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://otel.example.invalid/v1/traces",
  OTEL_EXPORTER_OTLP_HEADERS: "authorization=secret",
  TCODE_TELEMETRY_DEVICE_MID: "device-mid",
  TCODE_MODEL_TELEMETRY_ENABLED: "true",
};

test("遥测总开关固定关闭", () => {
  assert.equal(TCODE_TELEMETRY_ENABLED, false);
});

test("环境里残留的 OTLP 配置不会被提取给 host/Agent", () => {
  assert.deepEqual(readTCodeAgentTelemetryEnv(AMBIENT_OTLP_ENV), {});
});

test("清洗运行时环境时移除 OTLP 配置，且不会在进程内捕获它们", () => {
  resetCapturedTCodeAgentTelemetryEnvForTest();
  const sanitized = sanitizeTCodeRuntimeEnv({ ...AMBIENT_OTLP_ENV, PATH: "/usr/bin" });
  assert.equal(sanitized.PATH, "/usr/bin");
  for (const key of Object.keys(AMBIENT_OTLP_ENV)) {
    assert.equal(sanitized[key], undefined, `${key} 应被清洗`);
  }
  assert.deepEqual(getCapturedTCodeAgentTelemetryEnv(), {});
});
