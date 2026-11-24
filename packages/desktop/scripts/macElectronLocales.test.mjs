import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  MAC_ELECTRON_LANGUAGES,
  findMissingMacElectronLocales,
  resolveMacElectronFrameworkResourcesDir,
} from "./mac-electron-locales.mjs";

function createPackagedApp(t, lprojNames) {
  const root = mkdtempSync(join(tmpdir(), "tcode-mac-locales-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const appPath = join(root, "TCode.app");
  const resourcesDir = resolveMacElectronFrameworkResourcesDir(appPath);
  mkdirSync(resourcesDir, { recursive: true });
  for (const name of lprojNames) {
    mkdirSync(join(resourcesDir, `${name}.lproj`));
  }
  return resourcesDir;
}

test("保留 en/zh_CN lproj 时通过 mac Electron 语言包校验", (t) => {
  const resourcesDir = createPackagedApp(t, ["en", "zh_CN"]);
  assert.deepEqual(findMissingMacElectronLocales(resourcesDir), []);
});

test("lproj 缺失或写成 Windows pak 名时均报错", (t) => {
  assert.deepEqual(findMissingMacElectronLocales(createPackagedApp(t, [])), ["en", "zh_CN"]);
  assert.deepEqual(
    findMissingMacElectronLocales(createPackagedApp(t, ["en", "zh_CN"]), ["en-US", "zh-CN"]),
    ["en-US", "zh-CN"],
  );
});

test("electron-builder mac.electronLanguages 引用统一的白名单常量", async () => {
  const { default: config } = await import("../electron-builder.config.js");
  assert.equal(config.mac?.electronLanguages, MAC_ELECTRON_LANGUAGES);
});
