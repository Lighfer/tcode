import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fileNameOf,
  formatBytes,
  formatDateTime,
  formatDuration,
  interpolate,
  shortHash,
} from "../src/lib/format.js";

describe("formatBytes", () => {
  it("按 1024 进位并按量级保留小数", () => {
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(1023), "1023 B");
    assert.equal(formatBytes(1024), "1.0 KB");
    assert.equal(formatBytes(1536), "1.5 KB");
    assert.equal(formatBytes(10 * 1024), "10 KB");
    assert.equal(formatBytes(2048 * 1024 * 1024), "2.0 GB");
  });

  it("非法数值显示为占位符", () => {
    assert.equal(formatBytes(-1), "-");
    assert.equal(formatBytes(Number.NaN), "-");
    assert.equal(formatBytes(Number.POSITIVE_INFINITY), "-");
  });
});

describe("formatDuration", () => {
  it("按量级省略为零的高位单位", () => {
    assert.equal(formatDuration(5), "5s");
    assert.equal(formatDuration(65), "1m 5s");
    assert.equal(formatDuration(3_660), "1h 1m");
    assert.equal(formatDuration(90_061), "1d 1h 1m");
  });

  it("非法数值显示为占位符", () => {
    assert.equal(formatDuration(-1), "-");
    assert.equal(formatDuration(Number.NaN), "-");
  });
});

describe("formatDateTime", () => {
  it("无效时间戳显示为占位符", () => {
    assert.equal(formatDateTime(Number.NaN, "zh-CN"), "-");
  });

  it("有效时间戳按语言输出非空文本", () => {
    assert.notEqual(formatDateTime(1_700_000_000_000, "en-US"), "-");
  });
});

describe("文本辅助函数", () => {
  it("shortHash 只截断超长字符串", () => {
    assert.equal(shortHash("abcdef", 12), "abcdef");
    assert.equal(shortHash("0123456789abcdef", 12), "0123456789ab…");
  });

  it("fileNameOf 取路径最后一段", () => {
    assert.equal(fileNameOf("a/b/c.txt"), "c.txt");
    assert.equal(fileNameOf("c.txt"), "c.txt");
  });

  it("interpolate 替换已提供的变量并保留缺失的变量", () => {
    assert.equal(interpolate("{a}-{b}", { a: 1 }), "1-{b}");
    assert.equal(interpolate("无变量", undefined), "无变量");
  });
});
