# @tcode/tcode-cua

TCode Computer Use 的宿主适配包与运行时边界。Computer Use 作为独立的 Windows x64 插件由内网 Hub 分发，
本包不内置原版运行时：

- `createComputerUseRuntime` 先通过 `plugin-runtime` 解析并校验已安装的 Hub 插件（版本、清单与完整性），
  再委托给原版运行时；插件缺失或校验失败时明确报错并 fail-closed。
- `plugin-runtime` 负责定位安装态插件与描述运行时入口；`broker`、`pip-session`、`frame-contract`
  提供宿主侧协议入口。
- 权限端口保持隐私 fail-closed 语义。

接口、安装态与分发约束见 `computer-use-plugin.spec.md`。

License: Apache-2.0.
