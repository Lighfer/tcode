---
name: developing-mcp-apps
description: 使用随包官方 SDK 和本地构建工具，离线开发、构建并验证 TCode MCP 页面插件。
---

# 离线开发 MCP 页面插件

本技能来源于 ZCode 的 MCP App 开发指引。随包的 `developer-kit/node_modules` 提供官方 MCP SDK、
MCP Apps SDK、类型声明和构建工具；无需从互联网下载 SDK、脚手架或页面库。

1. 通过下述随包解释器入口运行 `developer-kit/init-app.mjs <新项目目录>`，目标目录必须为空。
2. 阅读生成的 `server.ts`、`app.ts`、`plugin-manifest.json`，实现需要的工具和页面。
3. 在新项目目录通过同一入口运行 `build.mjs`。发布目录为 `plugin/`，包含自包含服务和页面，不依赖开发目录。
4. 通过 TCode 现有本地插件安装或开发市场安装 `plugin/`。验证工具调用、手动打开页面、关闭重开、主题、
   工作区文件路径、取消和错误处理。需要导出时使用宿主声明的 `downloadFile`，不要绕过沙箱读写用户文件。

## 随包解释器入口

Windows x64 在 TCode 命令工具的 PowerShell 中读取宿主提供的入口，不使用系统 `node` 或 npm 安装。
将下面最后一行的脚本路径和参数替换为本次初始化或构建路径；路径必须作为独立参数传入：

```powershell
if (-not $env:TCODE_NODE_EXECUTABLE) { throw '当前客户端未提供随包 Node 入口，请更新 TCode。' }
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$env:ELECTRON_RUN_AS_NODE = $env:TCODE_NODE_RUN_AS_NODE
& $env:TCODE_NODE_EXECUTABLE '<插件目录>\developer-kit\init-app.mjs' '<新项目目录>' | Out-Host
if ($LASTEXITCODE -ne 0) { throw '随包解释器执行失败，请检查上一条错误。' }
```

输出管道使 PowerShell 等待桌面随包程序实际退出，避免目录尚未生成就开始构建。
初始化后进入新项目目录，以相同入口和输出管道执行 `build.mjs`。入口缺失时停止并报告，不能改用系统 PATH 或联网下载。
MCP 服务清单仍可声明标准 `node` 命令，客户端在当前 Host 启动处统一解析为随包解释器。

页面只创建一个 `App`，先安装回调再连接。通过 `callServerTool` 和 `readServerResource` 访问本插件服务。
可选能力先检查 `getHostCapabilities()`；TCode 继承的标准兼容扩展见原版 `references/zcode-host.md`。
长期文档事实由服务或工作区文件拥有，宿主 widgetState 只保存当前会话的临时展示状态。

模板用于 Windows x64 离线开发，构建出的纯 JavaScript 服务和页面可按实际目标平台另行验证。
新增第三方依赖须由管理员准备带许可证和校验值的离线输入，不能运行联网安装或引用公网字体/CDN。
不得仅因加载此技能而发布生产插件、安装到真实用户配置或发送消息。
