import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { extractBootstrapApplicationLocale } from "./desktopApplicationLocaleBootstrap.js";

test("extractBootstrapApplicationLocale 对遗留 ja-JP 收敛为 en-US 且保留其它开放语言", () => {
  assert.equal(extractBootstrapApplicationLocale({ locale: "en-US", uiLocale: "ja-JP" }), "en-US");
  assert.equal(extractBootstrapApplicationLocale({ locale: "ja-JP" }), "en-US");
  assert.equal(extractBootstrapApplicationLocale({ locale: "en-US", uiLocale: "ru-RU" }), "ru-RU");
  assert.equal(extractBootstrapApplicationLocale({ locale: "zh-CN", uiLocale: "zh-CN" }), "zh-CN");
  assert.equal(extractBootstrapApplicationLocale(null), undefined);
});

test("主进程 IPC SetApplicationLocale 与 applyApplicationLocale 均包含 isEnabledLocale 拦截守卫", () => {
  const ipcSource = readFileSync("packages/desktop/src/main/desktopMainIpcPlatform.ts", "utf8");
  const mainSource = readFileSync("packages/desktop/src/main/index.ts", "utf8");
  assert.match(ipcSource, /SetApplicationLocale[\s\S]*?isEnabledLocale\(result\.data\)/u);
  assert.match(
    mainSource,
    /applyApplicationLocale:\s*async\s*\(locale\)\s*=>\s*\{\s*if\s*\(!isEnabledLocale\(locale\)\)/u,
  );
});
