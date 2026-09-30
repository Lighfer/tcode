import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { en } from "../src/i18n/en.js";
import { DEFAULT_LOCALE, resolveLocale, translate } from "../src/i18n/translate.js";
import { zh } from "../src/i18n/zh.js";
import { ROUTE_IDS } from "../src/routes.js";

const PLACEHOLDER_PATTERN = /\{(\w+)\}/g;

function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER_PATTERN)].map((match) => match[1]!).sort();
}

describe("管理页文案", () => {
  it("中英文键集合完全一致", () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  });

  it("每条文案非空，且中英文使用同一组占位符", () => {
    for (const [key, chinese] of Object.entries(zh)) {
      const english = (en as Record<string, string>)[key];
      assert.ok(chinese.trim() !== "", `中文文案为空: ${key}`);
      assert.ok(english !== undefined && english.trim() !== "", `英文文案为空: ${key}`);
      assert.deepEqual(placeholdersOf(english!), placeholdersOf(chinese), `占位符不一致: ${key}`);
    }
  });

  it("每个页面路由都有导航文案", () => {
    for (const id of ROUTE_IDS) {
      assert.ok(`nav.${id}` in zh, `缺少导航文案: nav.${id}`);
    }
  });
});

describe("语言选择", () => {
  it("默认使用中文，不随浏览器语言变化", () => {
    assert.equal(DEFAULT_LOCALE, "zh");
    assert.equal(resolveLocale(null), "zh");
    assert.equal(resolveLocale("fr"), "zh");
  });

  it("只接受用户保存过的有效语言", () => {
    assert.equal(resolveLocale("en"), "en");
    assert.equal(resolveLocale("zh"), "zh");
  });

  it("按语言渲染文案并替换占位符", () => {
    assert.equal(translate("zh", "plugins.removed", { name: "demo" }), "已下架 demo");
    assert.equal(translate("en", "plugins.removed", { name: "demo" }), "Unpublished demo");
  });

  it("缺失的占位符参数原样保留", () => {
    assert.equal(translate("en", "plugins.removed"), "Unpublished {name}");
  });
});
