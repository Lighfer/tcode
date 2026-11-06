# Computer Use 固定输入与分发基线

本目录随 Git 提供两种不同用途的固定依赖，由 `manifest.json` 记录长度、版本和 SHA-256。二者都不是运行时下载缓存。

- `zcode-3.17.2-computer-use-win32-x64-inputs.zip`：当前默认重建输入，取自官方 ZCode 3.17.2 Windows x64 分发包，组件版本为 0.6.5。长度 29408624，SHA-256 `2e32ab4669f64943670349b64505e45907788534ff23393fa2ecda603d227377`。归档内 `computer-use-extracted/provenance.json` 逐项记录原始文件、长度和哈希；不包含完整安装器、截图、提取工具或无关应用入口。
- `computer-use-0.6.5-win32-x64.zip`：已有 0.6.5 完整分发包的原始副本，用于跨平台安装／更新契约验证，以及管理员需要时的原包分发。原生文件、实际依赖、SDK、文档、技能、许可证、适配源码及来源清单均保留，未重新打包或修改内容。它不是已上传 Hub 的证明，测试不会自动发布到真实服务。
- `computer-use-0.6.6-win32-x64.zip`：本轮尚未发布的 Windows x64 候选完整分发测试输入，由 `node scripts/computer-use/package-plugin.mjs --version 0.6.6 --out <新的隔离目录>` 从当前固定原版输入与正式适配源码生成。长度 20100388，当前 SHA-256 `0affc97195ca45cc8ac0a9c07d89d82d13f76fc8d866cd722e0a38d3fb1242da`；当前候选含继承父子IPC的Windows光标会话收尾、同一原协调器、物理实例退役hide/同ID恢复与原请求派发归属，阻止旧跨通道终态隐藏新动作，不启用MacPiP、不改原native。若候选实现变化，最终重建并同步此清单与测试输入，Hub 交付必须是最终确认的同一字节。它只用于完整包安装／升级契约，不能替代 `upstream` 原版输入重建。macOS/Linux 的文件合同验证不构成原生操作验收。

当前原始安装器为官方 `ZCode-3.17.2-win-x64.exe`，长度 233839504，SHA-256 `41edab524e9636451ba9db3f4d78b68d166e5602401267a14e63317f89c43e48`。固定来源地址和 Valid Authenticode 签署信息见 `manifest.json`。历史 `zcode-3.14.5-computer-use-win32-x64-inputs.zip` 仅作旧版重建参考，不是当前默认输入；原 0.6.5 内的 provenance 保留其原始来源，不改成新来源。原版插件清单声明 MIT；依赖各自的 LICENSE 随对应组件保留。新增 TCode 适配源码采用仓库根的 Apache-2.0 许可证。原版 `ax_native.node` 不修改，原版 Windows 连接鉴权限制保持既有决定，不把来源校验当作鉴权验证。

重建插件在 Windows x64 使用系统 .NET Framework 编译器执行，默认从本目录的原版输入解包，不再要求仓库外的 `zcode-reverse` 目录。已发布 0.6.5 基线保持原字节；新修复必须使用新版本，不能覆盖已发布的同版本包。升级测试读取两个真实完整包，不修订旧包版本元数据制造新版本。

本目录不包含个人配置或凭据。变更归档时同步更新清单及来源说明，执行固定资源校验和完整包契约测试。操作命令见 `docs/computer-use-release.md`，还原与验收规则见 `scripts/source-assets.spec.md`。
