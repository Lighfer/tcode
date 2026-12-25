import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  DISABLED_LOCALES,
  ENABLED_LOCALES,
  LOCALE_NATIVE_NAMES,
  SUPPORTED_LOCALES,
} from "@tcode/shared";
import {
  formatTrajectoryClockTime,
  formatTrajectoryDateTime,
} from "../src/ModelTrajectoryFormat.js";
import { LOCALE_MESSAGES } from "../src/i18n/localeMessages.js";
import {
  resolveSkillDisplayDescription,
  resolveSkillSourceLabel,
} from "../src/lib/builtinSkillI18n.js";
import { formatMessageTimeLabel, resolveHourDigits } from "../src/v4/messageTimeLabel.js";

test("语言目录包含 10 种语言代码并从可选切换入口屏蔽 ja-JP", () => {
  assert.deepEqual(
    [...SUPPORTED_LOCALES],
    ["zh-CN", "en-US", "ja-JP", "ko-KR", "es-ES", "pt-BR", "ru-RU", "id-ID", "hi-IN", "tr-TR"],
  );
  assert.deepEqual([...DISABLED_LOCALES], ["ja-JP"]);
  assert.deepEqual(
    [...ENABLED_LOCALES],
    ["zh-CN", "en-US", "ko-KR", "es-ES", "pt-BR", "ru-RU", "id-ID", "hi-IN", "tr-TR"],
  );
  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(LOCALE_MESSAGES[locale], `缺少 ${locale} 消息映射`);
    assert.ok(LOCALE_NATIVE_NAMES[locale], `缺少 ${locale} 本名`);
  }
  const footerSource = readFileSync("packages/ui/src/WorkspaceSidebarFooter.tsx", "utf8");
  const settingsHelpersSource = readFileSync("packages/ui/src/settingsPageHelpers.tsx", "utf8");
  const switcherSource = readFileSync("packages/ui/src/i18n/LocaleSwitcher.tsx", "utf8");
  const sidebarSource = readFileSync("packages/ui/src/WorkspaceSidebar.tsx", "utf8");
  assert.match(footerSource, /ENABLED_LOCALES\.map/u);
  assert.match(footerSource, /LOCALE_NATIVE_NAMES/u);
  assert.match(settingsHelpersSource, /ENABLED_LOCALES\.map/u);
  assert.match(switcherSource, /ENABLED_LOCALES/u);
  assert.match(sidebarSource, /isEnabledLocale\(/u);
});

test("不同界面语言下时间位数与消息时间标签按对应语言格式化", () => {
  assert.equal(resolveHourDigits("zh-CN"), "2-digit");
  assert.equal(resolveHourDigits("ja-JP"), "2-digit");
  assert.equal(resolveHourDigits("ru-RU"), "2-digit");
  assert.equal(resolveHourDigits("en-US"), "numeric");
  assert.equal(resolveHourDigits("ko-KR"), "numeric");

  const now = new Date(2026, 4, 20, 14, 30, 0).getTime();
  const sameDayMorning = new Date(2026, 4, 20, 9, 5, 0).getTime();
  const yesterdayMorning = new Date(2026, 4, 19, 9, 5, 0).getTime();
  const sameYearOlder = new Date(2026, 1, 8, 9, 5, 0).getTime();
  const previousYear = new Date(2025, 10, 2, 9, 5, 0).getTime();

  for (const locale of SUPPORTED_LOCALES) {
    const messages = LOCALE_MESSAGES[locale]!;
    const intl = {
      formatMessage: (
        descriptor: { id: string },
        values?: Record<string, string | number>,
      ): string => {
        const template = messages[descriptor.id] ?? descriptor.id;
        return template.replace(/\{(\w+)\}/g, (_all, key: string) =>
          String(values?.[key] ?? `{${key}}`),
        );
      },
    };
    const sameDayLabel = formatMessageTimeLabel(sameDayMorning, locale, intl, now);
    const yesterdayLabel = formatMessageTimeLabel(yesterdayMorning, locale, intl, now);
    const sameYearLabel = formatMessageTimeLabel(sameYearOlder, locale, intl, now);
    const previousYearLabel = formatMessageTimeLabel(previousYear, locale, intl, now);

    assert.ok(sameDayLabel && !sameDayLabel.includes("chat.message"), `${locale} 当天格式无效`);
    assert.ok(yesterdayLabel && !yesterdayLabel.includes("chat.message"), `${locale} 昨天格式无效`);
    assert.ok(sameYearLabel, `${locale} 同年日期格式无效`);
    assert.ok(previousYearLabel && /2025/.test(previousYearLabel), `${locale} 跨年日期应包含年份`);
  }
});

test("模型调用轨迹时间格式化在传入界面语言后按该语言输出且兼容非法时间", () => {
  const iso = "2026-05-20T09:05:06.000Z";
  for (const locale of SUPPORTED_LOCALES) {
    const clock = formatTrajectoryClockTime(iso, locale);
    const dt = formatTrajectoryDateTime(iso, locale);
    assert.ok(clock.length > 0 && clock !== iso);
    assert.ok(dt.length > 0 && dt !== iso);
  }
  assert.equal(formatTrajectoryClockTime("invalid-date", "zh-CN"), "invalid-date");
  assert.equal(formatTrajectoryDateTime("invalid-date", "ja-JP"), "invalid-date");
});

test("design-plugin 0.7.2 内置技能描述、图标资源与 5 语种来源标签完整登记", () => {
  assert.equal(existsSync("packages/ui/src/assets/plugin-icons/design.png"), true);
  const iconSource = readFileSync("packages/ui/src/lib/pluginIconSource.ts", "utf8");
  assert.match(iconSource, /"design@tcode-plugins-official":\s*designIconUrl/u);

  const zhDesc = resolveSkillDisplayDescription(
    {
      name: "design",
      description: "fallback",
      path: "/plugins/tcode-plugins-official/design/skills/design/SKILL.md",
      scope: "plugin",
      pluginName: "design",
    },
    "zh-CN",
  );
  assert.match(zhDesc, /HTML 设计稿/);

  const jaDesc = resolveSkillDisplayDescription(
    {
      name: "design",
      description: "fallback",
      path: "/plugins/tcode-plugins-official/design/skills/design/SKILL.md",
      scope: "plugin",
      pluginName: "design",
    },
    "ja-JP",
  );
  assert.match(jaDesc, /Design workflow for workspace deliverables/);

  assert.equal(resolveSkillSourceLabel("plugin", "zh-CN"), "插件");
  assert.equal(resolveSkillSourceLabel("plugin", "ja-JP"), "Plugin");
});
