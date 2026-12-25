import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  REPLY_LANGUAGE_MAX_LENGTH,
  TID_SETTINGS_REPLY_LANGUAGE_INPUT,
  type IPlatformService,
} from "@tcode/shared";
import { PlatformProvider } from "../src/hooks/usePlatform.js";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { ReplyLanguageSetting } from "../src/settings/ReplyLanguageSetting.js";
import {
  commitReplyLanguageDraft,
  resolveReplyLanguageKeyDown,
} from "../src/settings/replyLanguageSettingState.js";
import { SETTINGS_SEARCH_ITEMS } from "../src/settings-search/settingsSearchIndex.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");

function renderSetting(platform: Partial<IPlatformService>, value?: string): string {
  return renderToStaticMarkup(
    createElement(
      TCodeIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(
        PlatformProvider,
        { platform: platform as IPlatformService },
        createElement(ReplyLanguageSetting, { value }),
      ),
    ),
  );
}

test("桌面平台提供回复语言接口时渲染可编辑输入框", () => {
  const markup = renderSetting({ setReplyLanguage: async () => {} }, "简体中文");

  assert.match(markup, new RegExp(`data-testid="${TID_SETTINGS_REPLY_LANGUAGE_INPUT}"`, "u"));
  assert.match(markup, /value="简体中文"/u);
  assert.match(markup, new RegExp(`maxLength="${REPLY_LANGUAGE_MAX_LENGTH}"`, "iu"));
  assert.match(markup, /aria-label="回复语言"/u);
  assert.match(markup, /placeholder="例如：简体中文、English、日本語"/u);
});

test("没有回复语言平台接口时只显示本机可用提示", () => {
  const markup = renderSetting({});

  assert.doesNotMatch(markup, new RegExp(TID_SETTINGS_REPLY_LANGUAGE_INPUT, "u"));
  assert.ok(markup.includes(zhCN["settings.replyLanguageLocalOnly"]!));
});

test("回复语言提交会去除空白、跳过未变化值，并在失败时恢复已保存值", async () => {
  const calls: string[] = [];
  const saved = await commitReplyLanguageDraft({
    draft: "  English  ",
    savedValue: "",
    setReplyLanguage: async (language) => {
      calls.push(language);
    },
  });
  assert.deepEqual(saved, { draft: "English" });
  assert.deepEqual(calls, ["English"]);

  const unchanged = await commitReplyLanguageDraft({
    draft: "  ",
    savedValue: "",
    setReplyLanguage: async (language) => {
      calls.push(language);
    },
  });
  assert.deepEqual(unchanged, { draft: "" });
  assert.deepEqual(calls, ["English"]);

  const failed = await commitReplyLanguageDraft({
    draft: "日本語",
    savedValue: "简体中文",
    setReplyLanguage: async () => {
      throw new Error("write denied");
    },
  });
  assert.equal(failed.draft, "简体中文");
  assert.ok(failed.error instanceof Error);
});

test("回复语言输入支持 Enter 提交、Esc 回退并避开输入法组字", () => {
  assert.deepEqual(resolveReplyLanguageKeyDown({ key: "Enter" }, "简体中文"), {
    type: "blur",
  });
  assert.deepEqual(resolveReplyLanguageKeyDown({ key: "Escape" }, "简体中文"), {
    type: "revert",
    draft: "简体中文",
  });
  assert.equal(resolveReplyLanguageKeyDown({ key: "Enter", isComposing: true }, "简体中文"), null);
  assert.equal(
    resolveReplyLanguageKeyDown({ key: "Escape", nativeEvent: { isComposing: true } }, "简体中文"),
    null,
  );
  assert.equal(resolveReplyLanguageKeyDown({ key: "a" }, "简体中文"), null);
});

test("设置页接线回复语言设置并加入设置搜索索引", async () => {
  const searchItem = SETTINGS_SEARCH_ITEMS.find((item) => item.id === "settings.replyLanguage");
  assert.deepEqual(searchItem, {
    id: "settings.replyLanguage",
    section: "general",
    description: "settings.replyLanguageDescription",
    visibility: "all",
  });

  const settingsPage = await readFile(join(UI_SRC_DIR, "SettingsPage.tsx"), "utf8");
  assert.match(
    settingsPage,
    /<ReplyLanguageSetting value=\{sharedSettings\?\.replyLanguage\} \/>/u,
  );

  const component = await readFile(join(UI_SRC_DIR, "settings/ReplyLanguageSetting.tsx"), "utf8");
  assert.match(component, /platform\.setReplyLanguage!\(language\)/u);
  assert.match(component, /onBlur=\{\(\) => void commit\(\)\}/u);
  assert.match(component, /resolveReplyLanguageKeyDown\(event, value\)/u);
});
