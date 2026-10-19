# Computer Use 固定输入与分发基线

本目录随 Git 提供两种不同用途的固定依赖，由 `manifest.json` 记录长度、版本和 SHA-256。二者都不是运行时下载缓存。

- `zcode-3.14.5-computer-use-win32-x64-inputs.zip`：从项目所有者提供的 ZCode 3.14.5 Windows x64 产物选取 `scripts/computer-use/package-plugin.mjs` 实际使用的原版文件。组件版本为 0.6.3。归档内 `computer-use-extracted/provenance.json` 逐项记录原始文件、长度和哈希；不包含完整安装器、截图、提取工具或无关应用入口。
- `computer-use-0.6.5-win32-x64.zip`：已有 0.6.5 完整分发包的原始副本，用于跨平台安装／更新契约验证，以及管理员需要时的原包分发。原生文件、实际依赖、SDK、文档、技能、许可证、适配源码及来源清单均保留，未重新打包或修改内容。它不是已上传 Hub 的证明，测试不会自动发布到真实服务。

原始安装器为 `ZCode-3.14.5-win-x64.exe`，其 SHA-256 为 `50dd7533bc2f64ffd762465aa825072dd3f801e80027f3dc96a07cdf413f816e`。原版插件清单声明 MIT；依赖各自的 LICENSE 随对应组件保留。新增 TCode 适配源码采用仓库根的 Apache-2.0 许可证。原版 `ax_native.node` 不修改，原版 Windows 连接鉴权限制保持既有决定，不把来源校验当作鉴权验证。

重建插件在 Windows x64 使用系统 .NET Framework 编译器执行，默认从本目录的原版输入解包，不再要求仓库外的 `zcode-reverse` 目录。已发布 0.6.5 基线保持原字节；新修复必须使用新版本，不能覆盖已发布的同版本包。仅更新测试夹具的版本元数据不构成发布。

本目录不包含个人配置或凭据。变更归档时同步更新清单及来源说明，执行固定资源校验和完整包契约测试。操作命令见 `docs/computer-use-release.md`，还原与验收规则见 `scripts/source-assets.spec.md`。
