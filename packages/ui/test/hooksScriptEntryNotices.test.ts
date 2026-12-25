import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Hook } from "@tcode/shared";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { resolveWorkspaceHookReasonCodeMessageId } from "../src/settings/workspaceHookTrustState.js";

register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
  if (url.endsWith(".png")) {
    return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,";' };
  }
  return nextLoad(url, context);
}`,
  )}`,
);
const { HooksList } = await import("../src/settings/HooksList.js");

function createWorkspaceHook(overrides: Partial<Hook["workspaceHook"]> = {}): Hook {
  return {
    id: "workspace-hook-1",
    event: "PreToolUse",
    type: "command",
    command: "node scripts/hook.mjs",
    enabled: true,
    editable: false,
    workspaceHook: {
      sourceRootEnabled: true,
      declarationEnabled: true,
      runtimeHooksEnabled: true,
      configuredEnabled: true,
      sourcePath: "/workspace/.tcode/hooks.json",
      reviewItemId: "workspace-hook-1",
      workspaceIdentity: "local:/workspace",
      bundleDigest: "a".repeat(64),
      hookDeclarationDigest: "b".repeat(64),
      sourceFileIndex: 0,
      trustState: "pending_trust",
      ...overrides,
    },
  };
}

function renderHooksList(hooks: Hook[]): string {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(HooksList, {
        compatibilityHooks: [],
        editableHooks: hooks,
        operatingHookId: null,
        pluginHooks: [],
        trustActionAvailable: true,
        onEdit: () => {},
        onImport: async () => {},
        onTrust: async () => {},
        onToggle: async () => {},
        showInstalledSection: true,
      }),
    ),
  );
}

test("入口脚本不存在时显示原因徽标、隐藏信任按钮并保持 Switch 锁定关闭", () => {
  const markup = renderHooksList([
    createWorkspaceHook({
      trustState: "blocked_untrusted",
      scriptUnavailable: true,
    }),
  ]);

  assert.match(
    markup,
    new RegExp(`<span[^>]*>${zhCN["settings.hooks.review.scriptUnavailable"]}</span>`),
  );
  assert.doesNotMatch(markup, /lucide-shield-check/);
  assert.match(markup, /role="switch"[^>]*data-disabled=""|data-disabled=""[^>]*role="switch"/);
  assert.match(markup, /aria-checked="false"/);
  assert.match(markup, /disabled=""/);
});

test("未识别到入口脚本时在命令下展示说明，同时保留信任按钮", () => {
  const markup = renderHooksList([
    createWorkspaceHook({
      trustState: "pending_trust",
      scriptUnbound: true,
    }),
  ]);

  assert.match(markup, /data-testid="workspace-hook-unbound-notice"/);
  assert.match(markup, new RegExp(zhCN["settings.hooks.review.scriptUnbound"].slice(0, 12)));
  assert.match(markup, /lucide-shield-check/);
  assert.match(markup, new RegExp(`>${zhCN["settings.hooks.review.trust"]}<`));
});

test("脚本不可用拒绝原因映射到明确文案，未知原因仍回退通用拒绝", () => {
  assert.equal(
    resolveWorkspaceHookReasonCodeMessageId("workspace_hook_script_unavailable"),
    "settings.hooks.review.scriptUnavailable",
  );
  assert.equal(
    resolveWorkspaceHookReasonCodeMessageId("workspace_hooks_unknown_failure"),
    "settings.hooks.review.reason.rejected",
  );
});
