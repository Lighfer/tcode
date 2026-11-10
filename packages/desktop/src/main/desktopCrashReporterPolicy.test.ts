import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  isRemoteCrashReporterEnabled,
  resolveLocalCrashReporterOptions,
} from "./desktopCrashReporterPolicy.js";

test("ARMS 端点为空（默认）时远端上报未启用，需要启动本地转储", () => {
  assert.equal(isRemoteCrashReporterEnabled(""), false);
});

test("ARMS 端点非空时视为 ARMS 已接管 crashReporter", () => {
  assert.equal(isRemoteCrashReporterEnabled("https://rum.example.invalid/collect"), true);
});

test("ARMS 已接管时不再返回本地 crashReporter 参数，避免重复启动", () => {
  assert.equal(resolveLocalCrashReporterOptions(true, "TCode"), null);
});

test("本地 crashReporter 只落盘：不上传、占位地址不可解析、压缩转储", () => {
  assert.deepEqual(resolveLocalCrashReporterOptions(false, "TCode"), {
    companyName: "",
    productName: "TCode",
    submitURL: "https://tcode.invalid/local-crash-only",
    uploadToServer: false,
    compress: true,
  });
});

test("启动入口由 ARMS 端点推导 remoteCrashReporterEnabled，不再写死为 true", async () => {
  const source = await readFile(new URL("./appCrashCaptureBootstrap.ts", import.meta.url), "utf8");

  assert.match(
    source,
    /const remoteCrashReporterEnabled = isRemoteCrashReporterEnabled\(TCODE_ARMS_RUM_ENDPOINT\);/,
  );
  assert.match(source, /initializeCrashCapture\(\s*logger,\s*remoteCrashReporterEnabled,?\s*\)/);
  assert.doesNotMatch(source, /initializeCrashCapture\(\s*logger,\s*true,?\s*\)/);
});

test("崩溃捕获只经策略模块取得 crashReporter 参数，源码里没有上传开关字面量", async () => {
  const source = await readFile(new URL("./desktopCrashCapture.ts", import.meta.url), "utf8");

  assert.match(source, /resolveLocalCrashReporterOptions\(/);
  assert.equal(source.includes("uploadToServer"), false);
  assert.equal(source.includes("submitURL"), false);
});
