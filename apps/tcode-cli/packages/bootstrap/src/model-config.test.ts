import assert from "node:assert/strict";
import test from "node:test";
import { TCODE_APP_VERSION_ENV } from "@tcode/shared";
import { createRuntimeAiSdkModelExecutionConfig } from "./model-config.js";

// 模型请求会发往用户配置的任意第三方服务，默认请求头只能有 User-Agent，
// 不能带出设备、系统、语言、时区、渠道或站点归因等可追踪标识。
test("模型请求默认只携带 User-Agent", () => {
  const config = createRuntimeAiSdkModelExecutionConfig(
    { [TCODE_APP_VERSION_ENV]: "1.2.3" },
    { appVersion: "9.9.9" },
  );
  assert.deepEqual(config.defaultHeaders, { "User-Agent": "TCode/1.2.3" });
});

test("未提供环境变量时使用调用方传入的版本，均缺失时回退 unknown", () => {
  assert.deepEqual(
    createRuntimeAiSdkModelExecutionConfig({}, { appVersion: "0.0.6" }).defaultHeaders,
    {
      "User-Agent": "TCode/0.0.6",
    },
  );
  assert.deepEqual(createRuntimeAiSdkModelExecutionConfig({}).defaultHeaders, {
    "User-Agent": "TCode/unknown",
  });
});

test("含非可打印字符的版本号被丢弃，避免生成非法请求头", () => {
  assert.deepEqual(
    createRuntimeAiSdkModelExecutionConfig({ [TCODE_APP_VERSION_ENV]: "1.0.0\n" }, {})
      .defaultHeaders,
    { "User-Agent": "TCode/1.0.0" },
  );
  assert.deepEqual(
    createRuntimeAiSdkModelExecutionConfig({ [TCODE_APP_VERSION_ENV]: "版本" }, {}).defaultHeaders,
    { "User-Agent": "TCode/unknown" },
  );
});

test("网络配置只保留有值的字段", () => {
  const config = createRuntimeAiSdkModelExecutionConfig(
    {},
    { network: { httpProxy: "http://proxy:8080" } },
  );
  assert.deepEqual(config.network, { httpProxy: "http://proxy:8080" });
  assert.equal(createRuntimeAiSdkModelExecutionConfig({}, { network: {} }).network, undefined);
});
