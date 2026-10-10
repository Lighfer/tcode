import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_LOCALE, resolveLocale, translate } from "../src/i18n/translate.js";
import { zh } from "../src/i18n/zh.js";
import { ROUTE_IDS } from "../src/routes.js";
describe("管理台中文文案", () => {
  it("所有文案非空，所有路由都有导航标签", () => {
    for (const [key, text] of Object.entries(zh)) assert.ok(text.trim(), "中文文案为空：" + key);
    for (const id of ROUTE_IDS) assert.ok("nav." + id in zh);
  });
  it("默认、旧英文偏好和未知偏好均固定中文", () => {
    assert.equal(DEFAULT_LOCALE, "zh");
    for (const stored of [null, "zh", "en", "fr"]) assert.equal(resolveLocale(stored), "zh");
  });
  it("旧语言参数也使用中文并正确替换占位符", () => {
    for (const language of ["zh", "en"])
      assert.equal(translate(language, "plugins.removed", { name: "demo" }), "已下架 demo");
    assert.equal(translate("zh", "plugins.removed"), "已下架 {name}");
  });
});
