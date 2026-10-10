# Installing and updating a local plugin

本地新插件通过个人市场源登记；内网公开插件由 Hub 管理。

1. Keep the plugin directory on disk. Do not publish it as `tcode-plugins-official`.
2. Put or update a `marketplace.json` next to the plugin (use `upsert-dev-marketplace.mjs`).
3. In TCode: Plugin Store → Add → file or directory, point at that `marketplace.json` or its folder.
4. Install the plugin from the Personal segment, then enable it.
5. 更新时先修改插件文件和 `.tcode-plugin/plugin.json` 的 `version`，再运行 `upsert-dev-marketplace.mjs` 重新登记。脚本自动将清单版本发布到市场条目，无需手写 JSON；之后在 TCode 刷新个人市场并更新安装。

If the source is removed, an already installed plugin stays usable until uninstall, but it cannot update until the same source is added again.
