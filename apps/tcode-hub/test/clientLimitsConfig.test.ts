import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadHubConfig } from "../src/config.js";

const BASE_ENV = { HUB_DATA_DIR: "data-under-test" };

describe("客户端写接口保护的环境变量", () => {
  it("缺省值：每来源每秒 100 次、突发 300、终端总数上限 10000", () => {
    assert.deepEqual(loadHubConfig(BASE_ENV).clients, {
      ratePerSecond: 100,
      burst: 300,
      maxTerminals: 10_000,
    });
  });

  it("读取显式配置，去除首尾空白", () => {
    const config = loadHubConfig({
      ...BASE_ENV,
      HUB_CLIENT_RATE_PER_SECOND: " 20 ",
      HUB_CLIENT_RATE_BURST: "50",
      HUB_MAX_TERMINALS: "500",
    });

    assert.deepEqual(config.clients, { ratePerSecond: 20, burst: 50, maxTerminals: 500 });
  });

  it("速率与终端上限允许 0（分别表示不限速、不限制），空字符串视为未设置", () => {
    const config = loadHubConfig({
      ...BASE_ENV,
      HUB_CLIENT_RATE_PER_SECOND: "0",
      HUB_MAX_TERMINALS: "0",
      HUB_CLIENT_RATE_BURST: "  ",
    });

    assert.deepEqual(config.clients, { ratePerSecond: 0, burst: 300, maxTerminals: 0 });
  });

  it("非法取值启动时直接报错，异常信息带上下限与当前值", () => {
    const cases: Array<[string, string, string]> = [
      ["HUB_CLIENT_RATE_PER_SECOND", "-1", "0"],
      ["HUB_CLIENT_RATE_PER_SECOND", "1.5", "0"],
      ["HUB_CLIENT_RATE_PER_SECOND", "abc", "0"],
      ["HUB_CLIENT_RATE_BURST", "0", "1"],
      ["HUB_CLIENT_RATE_BURST", "2.5", "1"],
      ["HUB_MAX_TERMINALS", "-10", "0"],
      ["HUB_MAX_TERMINALS", "Infinity", "0"],
    ];
    for (const [name, value, minimum] of cases) {
      assert.throws(
        () => loadHubConfig({ ...BASE_ENV, [name]: value }),
        { message: `环境变量 ${name} 必须是不小于 ${minimum} 的整数，当前值: ${value}` },
        `${name}=${value}`,
      );
    }
  });
});
