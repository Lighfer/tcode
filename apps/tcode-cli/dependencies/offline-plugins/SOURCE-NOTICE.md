# Hub 离线插件固定来源

来源为 ZCode 插件仓库 <https://github.com/zai-org/zcode-plugins>，固定提交
`a92f7ce079fd7d3cc15b428dbd87522d3576a5b4`。归档下载地址、原版版本、许可证、字节长度和 SHA-256
逐项记录在 `manifest.json`。原版归档保持原字节；其中的 LICENSE、dist/licenses 和第三方声明一并保留。

Excalidraw 由上游社区维护者 zcoder 维护。九个 Craft 插件的编辑器分别来自其原项目，
编译版本、工具定义、字体、适配和第三方许可见各包的 `dist/BUILD.json`、`dist/licenses` 及上游说明。
video2code 与 zcode-mcp-app-dev 保留 ZCode 的实现、技能及许可证。

这里是构建和真实包契约使用的固定输入。解包后的源文件、测试、依赖缓存和新组装包只放
`.codex-runtime`，不作为换机源码还原的前置条件。依赖不全或校验失败时必须停止，不能联网补齐。

TCode 适配后的插件使用独立版本并在其 `source/tcode-offline.json` 记录来源摘要、原版版本和修改原因。
插件仍经 Hub 单独发布，不随桌面首装自动安装，也不因构建而自动上传到生产服务。

Windows x64 的 FFmpeg 固定输入从 Gyan 官方完整 ZIP 中仅保留实际使用的 ffmpeg、ffprobe、许可证和说明，
不修改原生程序字节。原归档与精简归档的长度、SHA-256、来源和适配原因同时记录在清单中，避免将未使用的
播放器和文档作为每台开发设备的必需输入。其它固定运行输入及完整 npm 锁文件、wheel 元数据和许可证均随包保留。
