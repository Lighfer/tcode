import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBrowserLoadFailureMessage } from "../src/embeddedBrowserHelpers.js";

test("去掉 Electron IPC 前缀和被加载的地址，只留 Chromium 错误码", () => {
  assert.equal(
    normalizeBrowserLoadFailureMessage(
      "Error invoking remote method 'tcode:browser-view-load-url': Error: ERR_CERT_AUTHORITY_INVALID (-202) loading 'https://127.0.0.1:18961/'",
    ),
    "ERR_CERT_AUTHORITY_INVALID (-202)",
  );
});

test("不带前缀或地址的原文保持不变", () => {
  assert.equal(
    normalizeBrowserLoadFailureMessage("ERR_CONNECTION_REFUSED"),
    "ERR_CONNECTION_REFUSED",
  );
  assert.equal(
    normalizeBrowserLoadFailureMessage("renderer crashed (139)"),
    "renderer crashed (139)",
  );
});

test("只去掉末尾的 loading 地址，不动正文里的同名词", () => {
  assert.equal(
    normalizeBrowserLoadFailureMessage(
      "ERR_NAME_NOT_RESOLVED (-105) loading 'https://hub.invalid/'",
    ),
    "ERR_NAME_NOT_RESOLVED (-105)",
  );
  assert.equal(
    normalizeBrowserLoadFailureMessage("loading assets failed"),
    "loading assets failed",
  );
});
