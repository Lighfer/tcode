import assert from "node:assert/strict";
import test from "node:test";
import { HUB_MANAGED_NO_KEY_PLACEHOLDER } from "@tcode/provider";
import { hubControlEn, hubControlZh } from "../src/i18n/locales/hub-control.js";
import { resolveHubManagedKeyState } from "../src/lib/hubManagedKeyState.js";

test("设置了个人密钥时始终显示个人密钥", () => {
  assert.equal(
    resolveHubManagedKeyState({ personalKeyConfigured: true, effectiveApiKey: "sk-personal" }),
    "personal",
  );
  assert.equal(
    resolveHubManagedKeyState({
      personalKeyConfigured: true,
      effectiveApiKey: HUB_MANAGED_NO_KEY_PLACEHOLDER,
    }),
    "personal",
  );
});

test("Hub 提供了真实密钥时显示共享密钥", () => {
  assert.equal(
    resolveHubManagedKeyState({ personalKeyConfigured: false, effectiveApiKey: "sk-from-hub" }),
    "shared",
  );
});

test("Hub 没有配置密钥时只有占位值，必须如实显示为未配置", () => {
  assert.equal(
    resolveHubManagedKeyState({
      personalKeyConfigured: false,
      effectiveApiKey: HUB_MANAGED_NO_KEY_PLACEHOLDER,
    }),
    "missing",
  );
  assert.equal(
    resolveHubManagedKeyState({ personalKeyConfigured: false, effectiveApiKey: "" }),
    "missing",
  );
});

test("三种状态的文案键在中英文里都存在", () => {
  for (const key of ["hub.key.personal", "hub.key.shared", "hub.key.missing"] as const) {
    assert.ok(hubControlZh[key], `中文缺少 ${key}`);
    assert.ok(hubControlEn[key], `英文缺少 ${key}`);
  }
});
