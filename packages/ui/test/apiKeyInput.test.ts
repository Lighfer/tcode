import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TID_MODEL_PROVIDER_API_KEY_INPUT } from "@tcode/shared";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import { ApiKeyInput } from "../src/settings/model-provider-section/ApiKeyInput.js";

function renderApiKeyInput(input: { value: string; visible: boolean; readOnly?: boolean }): string {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(ApiKeyInput, {
        ...input,
        onChange: () => {},
        onBlur: () => {},
        onToggleVisibility: () => {},
      }),
    ),
  );
}

test("ApiKeyInput 渲染自适应行高样式与固定右侧按钮布局", () => {
  const markup = renderApiKeyInput({ value: "sk-test", visible: false });

  assert.match(markup, new RegExp(`data-testid="${TID_MODEL_PROVIDER_API_KEY_INPUT}"`, "u"));
  assert.match(markup, /type="password"/u);
  assert.match(markup, /class="[^"]*pr-10/u);
  assert.match(markup, /class="[^"]*h-auto/u);
  assert.match(markup, /class="[^"]*min-h-9/u);
  assert.match(markup, /class="[^"]*absolute top-1\/2 right-1\.5 -translate-y-1\/2/u);
  assert.ok(markup.includes("sk-test"), "受控值必须进入输入框");
});

test("ApiKeyInput 可见性与只读态控制输入类型和按钮禁用", () => {
  const visibleMarkup = renderApiKeyInput({ value: "sk-test", visible: true });
  assert.match(visibleMarkup, /type="text"/u);
  assert.doesNotMatch(visibleMarkup, /disabled=""/u);

  const readOnlyMarkup = renderApiKeyInput({ value: "sk-test", visible: true, readOnly: true });
  assert.match(readOnlyMarkup, /type="password"/u);
  assert.match(readOnlyMarkup, /disabled=""/u);
  assert.equal((readOnlyMarkup.match(/disabled=""/gu) ?? []).length, 2, "输入框与切换按钮都应禁用");
});
