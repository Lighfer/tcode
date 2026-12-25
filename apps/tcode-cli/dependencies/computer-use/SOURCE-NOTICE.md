# Computer Use 固定输入与分发基线

本目录随 Git 提供两种不同用途的固定依赖，由 `manifest.json` 记录长度、版本和 SHA-256。二者都不是运行时下载缓存。

- `zcode-3.17.2-computer-use-win32-x64-inputs.zip`：当前默认重建输入，取自官方 ZCode 3.17.2 Windows x64 分发包，组件版本为 0.6.5。长度 29408624，SHA-256 `2e32ab4669f64943670349b64505e45907788534ff23393fa2ecda603d227377`。归档内 `computer-use-extracted/provenance.json` 逐项记录原始文件、长度和哈希；不包含完整安装器、截图、提取工具或无关应用入口。
- `computer-use-0.6.5-win32-x64.zip`：已有 0.6.5 完整分发包的原始副本，用于跨平台安装／更新契约验证，以及管理员需要时的原包分发。原生文件、实际依赖、SDK、文档、技能、许可证、适配源码及来源清单均保留，未重新打包或修改内容。它不是已上传 Hub 的证明，测试不会自动发布到真实服务。
- `computer-use-0.6.6-win32-x64.zip`：Windows x64 完整分发基线，由 `node scripts/computer-use/package-plugin.mjs --version 0.6.6 --out <新的隔离目录>` 从当前固定原版输入与正式适配源码生成。长度 20100388，SHA-256 `0affc97195ca45cc8ac0a9c07d89d82d13f76fc8d866cd722e0a38d3fb1242da`；含继承父子IPC的Windows光标会话收尾、同一原协调器、物理实例退役hide/同ID恢复与原请求派发归属，阻止旧跨通道终态隐藏新动作，不启用MacPiP、不改原native。字节已固定，不再重建，Hub 交付必须是同一字节。它只用于完整包安装／升级契约，不能替代 `upstream` 原版输入重建。macOS/Linux 的文件合同验证不构成原生操作验收。
- `computer-use-0.6.7-win32-x64.zip`：0.6.6 之上的修复版完整分发基线，由 `node scripts/computer-use/package-plugin.mjs --version 0.6.7 --out <新的隔离目录>` 从同一份固定原版输入与正式适配源码生成。长度 20109295，SHA-256 `6a77f4ffa8e92f8e656df11a7d0118ebf745e06c71f52ee4399ce27bbc45eb5b`。只替换 TCode 适配层：SDK 的失败码归类与新增的 `INVALID_ARGUMENT`、按文字选择只用最近一次观察的元素文本（文本输入类动作之后须先重新观察，否则以 `STALE_STATE` 拒绝）、Windows helper 的 TCode 自己窗口守卫与品牌、桥接程序的后台选择文本置前保护、技能与文档的引导语句和使用约束；原版 `ax_native.node` 字节与 0.6.6 相同。桥接程序每次编译得到的字节不同，因此该文件固定后不能重建替换，Hub 交付必须是同一字节，新的修复使用新版本号。它只用于完整包安装／升级契约，不能替代 `upstream` 原版输入重建，也不是已登记到 Hub 的证明。
- `computer-use-0.6.8-win32-x64.zip` 沿用原版输入和原生模块，在 TCode SDK 适配层引入 ZCode 4.2.0 公开提交 `82a618d43999f50b22115cfba5d602ec2c6b9e8b` 的观察结果输出规则。静默观察不产生可见帧，多帧结果与随 TCode 0.0.23 发布的 Node REPL Host 配合。仅发给 Windows x64、Electron 44.7.0 且 TCode 不低于 0.0.23 的客户端。长度 20109646 字节，SHA-256 `9db8572cb1330743fb3904acab80c4b135d9f1bb20e8d5d3ecf0d696459e316f`。分发使用固定 ZIP，不能重建覆盖。

当前原始安装器为官方 `ZCode-3.17.2-win-x64.exe`，长度 233839504，SHA-256 `41edab524e9636451ba9db3f4d78b68d166e5602401267a14e63317f89c43e48`。固定来源地址和 Valid Authenticode 签署信息见 `manifest.json`。历史 `zcode-3.14.5-computer-use-win32-x64-inputs.zip` 仅作旧版重建参考，不是当前默认输入；原 0.6.5 内的 provenance 保留其原始来源，不改成新来源。原版插件清单声明 MIT；依赖各自的 LICENSE 随对应组件保留。新增 TCode 适配源码采用仓库根的 Apache-2.0 许可证。原版 `ax_native.node` 不修改，原版 Windows 连接鉴权限制保持既有决定，不把来源校验当作鉴权验证。

重建插件在 Windows x64 使用系统 .NET Framework 编译器执行，默认从本目录的原版输入解包，不再要求仓库外的 `zcode-reverse` 目录。已固定的 0.6.5、0.6.6、0.6.7、0.6.8 保持原字节；新修复必须使用新版本，不能覆盖同版本包。升级测试读取真实完整包（0.6.5 → 0.6.6 → 0.6.7 → 0.6.8），不修订旧包版本元数据制造新版本。

本目录不包含个人配置或凭据。变更归档时同步更新清单及来源说明，执行固定资源校验和完整包契约测试。操作命令见 `docs/computer-use-release.md`，还原与验收规则见 `scripts/source-assets.spec.md`。
