# About 窗口产品身份

## 行为

关于窗口展示 TCode 品牌标和产品版本，不展示 Electron 运行时版本。

- Logo：与登录页相同的 T 标
- 版本：仓库根 `package.json` 的产品版本，当前为 `0.0.6`。发版 tag `v*` 去掉 `v` 后必须与该版本及 `@tcode/desktop` 的 `package.json` 一致。
- 开发态不能使用 `app.getVersion()`，unpackaged Electron 会回落到 Electron 版本（如 41.0.3）

## 所有者

`createAboutSnapshot` 是 About 展示版本的唯一投影。来源顺序：调用方显式版本 → 打包 `build-meta.json` → `@tcode/desktop` 的 `package.json` → 编译期 `TCODE_VERSION`。

原生帮助菜单不再提供「问题上报」和「更新日志」外链入口。应用内反馈入口统一为「同讯反馈」提示，见 `packages/ui/src/lib/tcodeFeedback.spec.md`。
