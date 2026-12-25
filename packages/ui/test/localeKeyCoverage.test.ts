import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import enUS from "../src/i18n/locales/en-US.js";
import esES from "../src/i18n/locales/es-ES.js";
import hiIN from "../src/i18n/locales/hi-IN.js";
import idID from "../src/i18n/locales/id-ID.js";
import jaJP from "../src/i18n/locales/ja-JP.js";
import koKR from "../src/i18n/locales/ko-KR.js";
import ptBR from "../src/i18n/locales/pt-BR.js";
import ruRU from "../src/i18n/locales/ru-RU.js";
import trTR from "../src/i18n/locales/tr-TR.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

const SOURCE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../src");

/** 只检查 `formatMessage({ id: "字面量" })` 形式；拼接出来的动态键无法静态核对，不在范围内。 */
const LITERAL_ID_PATTERN = /formatMessage\(\s*\{\s*id:\s*"([A-Za-z0-9_.-]+)"/g;

async function collectSourceFiles(directory: string, files: string[] = []): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "locales") continue;
      await collectSourceFiles(join(directory, entry.name), files);
      continue;
    }
    if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      files.push(join(directory, entry.name));
    }
  }
  return files;
}

async function collectUsedLiteralIds(): Promise<Map<string, string>> {
  const used = new Map<string, string>();
  for (const file of await collectSourceFiles(SOURCE_ROOT)) {
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(LITERAL_ID_PATTERN)) {
      const id = match[1]!;
      if (!used.has(id)) used.set(id, file.slice(SOURCE_ROOT.length + 1));
    }
  }
  return used;
}

test("界面代码里直接引用的消息键必须同时存在于中文与英文语言包，避免界面显示原始键名", async () => {
  const used = await collectUsedLiteralIds();
  assert.ok(used.size > 1000, `应能扫描到大量消息键，实际 ${used.size}，扫描范围可能失效`);

  const missing: string[] = [];
  for (const [id, file] of used) {
    if (!(id in zhCN)) missing.push(`zh-CN 缺少 ${id}（引用于 ${file}）`);
    if (!(id in enUS)) missing.push(`en-US 缺少 ${id}（引用于 ${file}）`);
  }

  assert.deepEqual(missing, []);
});

test("项目管理页的设备标签有中英文文案", () => {
  assert.equal(zhCN["project.thisComputer"], "这台电脑");
  assert.equal(enUS["project.thisComputer"], "This computer");
});

test("请求批准的说明与实际行为一致：编辑任何文件都询问，不只是外部文件", () => {
  assert.equal(zhCN["mode.description.glm.build"], "编辑文件和使用互联网时始终询问");
  assert.doesNotMatch(zhCN["mode.description.glm.build"]!, /外部/);
});

test("个人来源空状态指向真实存在的入口「添加」与「添加插件市场」", () => {
  const zhEmpty = zhCN["settings.plugins.store.personalEmpty"]!;
  assert.match(zhEmpty, new RegExp(`「${zhCN["pluginCreator.add"]}」`));
  assert.match(zhEmpty, new RegExp(`「${zhCN["pluginCreator.addMarketplace"]}」`));
  assert.doesNotMatch(zhEmpty, /「创建」/);

  const enEmpty = enUS["settings.plugins.store.personalEmpty"]!;
  assert.match(enEmpty, new RegExp(enUS["pluginCreator.add"]!));
  assert.match(enEmpty, new RegExp(enUS["pluginCreator.addMarketplace"]!));
  assert.doesNotMatch(enEmpty, /Use Create/);
});

function extractIcuVariables(message: string): string[] {
  const names = new Set<string>();
  for (const match of message.matchAll(/\{([A-Za-z0-9_]+)(?:,|\})/g)) {
    names.add(match[1]!);
  }
  return [...names].sort();
}

test("界面语言包补齐宿主内置 MCP 文案且共享键 ICU 占位符完全一致", () => {
  const dicts = {
    "zh-CN": zhCN,
    "ja-JP": jaJP,
    "ko-KR": koKR,
    "ru-RU": ruRU,
    "es-ES": esES,
    "pt-BR": ptBR,
    "id-ID": idID,
    "hi-IN": hiIN,
    "tr-TR": trTR,
  } as const;

  for (const [locale, dict] of [
    ["en-US", enUS],
    ["zh-CN", zhCN],
    ["ja-JP", jaJP],
    ["ko-KR", koKR],
    ["ru-RU", ruRU],
  ] as const) {
    assert.ok(
      typeof dict["settings.mcp.host.active"] === "string" &&
        dict["settings.mcp.host.active"]!.trim().length > 0,
      `${locale} 缺少 settings.mcp.host.active`,
    );
    assert.ok(
      typeof dict["settings.mcp.host.activeDescription"] === "string" &&
        dict["settings.mcp.host.activeDescription"]!.includes("{pluginName}"),
      `${locale} 的 settings.mcp.host.activeDescription 必须包含 {pluginName}`,
    );
  }

  const mismatches: string[] = [];
  const missingByLocale: string[] = [];
  for (const [locale, dict] of Object.entries(dicts)) {
    const missingKeys = Object.keys(enUS).filter((key) => !(key in dict));
    if (missingKeys.length > 0) {
      missingByLocale.push(
        `${locale} 缺少 ${missingKeys.length} 个键，例如 ${missingKeys.slice(0, 5).join(", ")}`,
      );
    }
  }
  assert.deepEqual(missingByLocale, [], "界面语言包必须覆盖 en-US 的全部消息键");

  for (const [key, expectedTemplate] of Object.entries(enUS)) {
    const expectedVars = extractIcuVariables(expectedTemplate);
    for (const [locale, dict] of Object.entries(dicts)) {
      const actualVars = extractIcuVariables(dict[key]!);
      if (expectedVars.join(",") !== actualVars.join(",")) {
        mismatches.push(
          `${locale}:${key} 期望 [${expectedVars.join(",")}] 实际 [${actualVars.join(",")}]`,
        );
      }
    }
  }
  assert.deepEqual(mismatches, []);
});
