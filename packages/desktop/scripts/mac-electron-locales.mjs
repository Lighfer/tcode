// macOS Electron locale 白名单与打包产物守卫。
//
// electron-builder 会将 electronLanguages 与 locale 基名匹配；在 macOS 上这些目录是
// Electron Framework 内的 *.lproj（en、zh_CN），而不是 Windows/Linux 的 locales/*.pak
// （en-US、zh-CN）。名称不匹配会悄悄剥离所有 lproj，导致 Chromium 内置文案（如视频控件菜单）消失。
import { existsSync } from "node:fs";
import { join } from "node:path";

export const MAC_ELECTRON_LANGUAGES = ["en", "zh_CN"];

export function resolveMacElectronFrameworkResourcesDir(appPath) {
  return join(appPath, "Contents", "Frameworks", "Electron Framework.framework", "Resources");
}

export function findMissingMacElectronLocales(
  frameworkResourcesDir,
  languages = MAC_ELECTRON_LANGUAGES,
) {
  return languages.filter(
    (language) => !existsSync(join(frameworkResourcesDir, `${language}.lproj`)),
  );
}
