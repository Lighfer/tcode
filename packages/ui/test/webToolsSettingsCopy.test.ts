import assert from "node:assert/strict";
import { test } from "node:test";

import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

/**
 * 三个联网工具开关共用同一条生效规则。新建任务页会提前预热一个草稿会话，
 * 它在创建时取一次开关取值，所以说明文字必须写明已打开的草稿沿用旧设置、需要重新新建任务。
 */
const DESCRIPTION_IDS = [
  "settings.webFetchDescription",
  "settings.webFetchPrivateNetworkDescription",
  "settings.webSearchDescription",
] as const;

test("联网工具说明写明已打开的新任务草稿沿用旧设置，需要重新点新建任务", () => {
  for (const id of DESCRIPTION_IDS) {
    const zh = (zhCN as Record<string, string>)[id];
    const en = (enUS as Record<string, string>)[id];

    assert.ok(zh, `zh-CN 缺少 ${id}`);
    assert.ok(en, `en-US 缺少 ${id}`);
    assert.ok(
      zh.includes("草稿") && zh.includes("“新建任务”"),
      `${id} 的中文说明没有写明草稿与“新建任务”：${zh}`,
    );
    assert.ok(
      en.includes("draft") && en.includes("New task"),
      `${id} 的英文说明没有写明 draft 与 New task：${en}`,
    );
  }
});

test("联网工具说明仍保留原有的生效范围表述", () => {
  for (const id of DESCRIPTION_IDS) {
    const zh = (zhCN as Record<string, string>)[id]!;
    const en = (enUS as Record<string, string>)[id]!;

    assert.ok(
      zh.includes("仅对新建会话和应用重启后恢复的会话生效"),
      `${id} 中文缺少生效范围：${zh}`,
    );
    assert.ok(
      en.includes("applies to new sessions and sessions restored after an app restart"),
      `${id} 英文缺少生效范围：${en}`,
    );
  }
});
