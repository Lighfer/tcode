# 界面语言的默认值与优先级

## 行为

全新安装（没有 `setting.json`，也没有窗口级语言缓存）默认使用简体中文，不随操作系统语言变化。「跟随系统」是设置里的显式选项，只有用户选中后才按系统语言解析。

```text
首帧语言  = 窗口启动参数 locale ?? localStorage 缓存 ?? DEFAULT_LOCALE(zh-CN)
读到设置后 = localStorage 缓存 ?? settings.localePreference ?? settings.locale
            （远控入口 preferSettingServiceLocale 时以桌面 settings.locale 为准）
settings.localePreference 缺省 = zh-CN
```

- 已落盘的 `localePreference`（包括 `system`、`en-US`）保持原值，不因默认值变化被改写。
- 只有 `locale`、没有 `localePreference` 的旧配置，仍按既有迁移把 `locale` 当作显式偏好。
- 主进程的应用语言只来自 `settings.locale`；读取设置失败时保持 `DEFAULT_LOCALE`，不再回退到系统语言。启动阶段的对话框文案与应用语言一致。
- 选中「跟随系统」后，渲染进程通过宿主的系统语言解析出 `locale` 并写回 `setting.json`，主进程据此重建菜单、右键菜单与 Dock 文案。

## 已屏蔽语言（`ja-JP`）

- 保留日文翻译表（`packages/ui/src/i18n/locales/ja-JP.ts`）、`SUPPORTED_LOCALES` 中的 `"ja-JP"` 枚举值及格式化兼容判断代码，不删除底层实现。
- 统一由 `@tcode/shared` 的 `DISABLED_LOCALES` / `ENABLED_LOCALES` / `sanitizeLocale` / `isEnabledLocale` 定义开放语言集合；设置页、侧边栏语言菜单及 `LocaleSwitcher` 只展示和循环 `ENABLED_LOCALES`，不向用户暴露 `ja-JP`（`日本語`）切换入口。
- 当操作系统语言为 `ja*`、已有 `setting.json` / `localStorage` / 配置备份遗留 `"ja-JP"` 或旧格式 `uiLocale: "ja-JP"` 时，启动读取、设置合并与持久化均安全收敛到 `"en-US"`（同时在首次读取时触发迁移写盘清理），不得触发设置 schema 校验失败而重置整份配置。
- 直接调用 `setLocalePreference("ja-JP")`、`setLocale("ja-JP")`、跨窗口广播或桌面 IPC `SetApplicationLocale("ja-JP")` 时必须拦截忽略，保持当前已激活语言不被误改写。

## 所有者

语言偏好的持久化所有者是 `setting.json` 的 `localePreference`；`locale` 是解析后的实际语言，供主进程菜单与远控使用。`localStorage["tcode-locale-preference"]` 只是渲染进程的首帧缓存，不是独立事实来源。开放界面语言集合的所有者是 `@tcode/shared/src/locale.ts`（`DISABLED_LOCALES` / `ENABLED_LOCALES`）。

## 验收

- 系统语言为英文、配置目录为空时，首屏、引导页与设置页均为中文。
- 在设置里选择「跟随系统」后，英文系统显示英文，日文系统安全收敛到英文，并把 `locale` 写回配置。
- 已有 `localePreference: "en-US"` 或 `"system"` 的配置升级后保持不变。
- 只有 `locale: "en-US"` 的旧配置升级后仍为英文。
- 磁盘或缓存遗留 `ja-JP` 时重启自动收敛为 `en-US` 且其余设置不丢失；设置页与侧边栏均不出现 `日本語` 选项，直接向 UI 或桌面 IPC 传入 `ja-JP` 时当前语言保持不变。
