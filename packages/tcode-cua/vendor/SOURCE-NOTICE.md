# 原版宿主与截图契约

这些文件来自项目所有者提供的 ZCode 3.14.5 Windows x64 产物，通过 `scripts/computer-use/recover-original-module.mjs` 读取 AST 恢复指定符号及其依赖；不执行原版应用入口。每个目录的 `provenance.json` 记录原文件和恢复文件的 SHA-256。

原版 Computer Use 插件清单声明 MIT。原版声明和随包依赖许可保留在 Hub 插件包中。这里保留原始协议标识、环境变量与截图元数据标记，以兼容 Windows helper；客户端产品名称和安装身份由外层适配。

此目录是恢复后的第三方产物，排除业务代码 Lint 和格式改写。适配代码、提取脚本和验证测试仍执行仓库检查。
