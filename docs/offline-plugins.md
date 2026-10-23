# Hub 离线插件准备与验收

Hub 的内容插件继续通过现有插件市场安装和管理，分发包由管理员在可访问固定源码资源的开发环境准备，
终端不连接 npm、PyPI、GitHub 或字体 CDN。产品规则见 [离线插件规格](../apps/tcode-hub/offline-plugins.spec.md)。

## 固定输入与构建

原版插件归档、Windows 运行环境、完整依赖和许可证位于
`apps/tcode-cli/dependencies/offline-plugins`。构建先调用 `scripts/source-assets.mjs` 校验清单中的
长度和 SHA-256；缺失或不符直接失败。准备脚本不会联网补包，也不会自动上传 Hub。

在仓库根目录执行：

```powershell
node scripts/source-assets.mjs
node scripts/offline-plugins/package-ui.mjs
node scripts/offline-plugins/package-video.mjs
```

默认输出为 `.codex-runtime/approval-plugins/build/latest`。`packages` 中每个插件只保留当前 ZIP；
`ui-plugins.json` 和 `video-plugin.json` 记录实际版本、长度和摘要，`work` 为可再生的构建中间数据。
准备脚本可通过第一个位置参数选择其它输出目录，但输出仍应置于 `.codex-runtime`。

UI 范围为 Excalidraw、PhotoCraft、VectorCraft、PDFCraft、DesignCraft、WordCraft、
GridCraft、DeckCraft、CADCraft、SoundCraft 和 MCP 页面开发技能。修改后的包使用独立版本及来源记录，
不覆盖已经发布的同名同版本归档。本次不集成 OpenPencil；连同视频插件共十二项。

本批开发技能附带的是 Windows x64 版构建工具；其它系统需要另外准备对应平台的完整工具包，不能在终端
通过联网安装来补齐。界面服务的脚本与 WASM 可跨平台，不等于已经完成其它系统的运行和构建验收。

## Windows 视频运行环境

video2code 完整包仅支持 Windows x64，包含 Python、Node/npm、FFmpeg/FFprobe、媒体库与网页模板依赖。
终端不要求预装这些程序。首次启用在插件数据目录解开内层运行环境，两个 MCP 共用文件锁和就绪标记；
后续启动继续校验实际运行文件。不要把该数据目录或构建缓存复制回固定源码输入。

SessionStart 只输出入口和目录，不后台安装或预热。普通消息、网址、计划和结束检查不初始化完整环境；
收到真实本地视频后才加载媒体依赖读取时长。会话提供实际插件目录和数据目录，可在 PowerShell 中调用：

```powershell
& "<插件目录>\runtime\python\python.exe" -X utf8 -B "<插件目录>\scripts\bootstrap.py" "<插件目录>" "<插件数据目录>" env-check
```

其它子命令为 `init-webapp`、`relink`、`build`、`python`、`node`、`ffmpeg` 和 `ffprobe`。
网页初始化只接受空目录，不执行 Git 操作或依赖安装；新增依赖由管理员更新固定完整包。全栈开发技能使用
随包 Express 与 Node 内置 SQLite。部署只监听回环，子进程确认自身就绪后返回网址，重部署复用网址，
MCP 关闭后服务随之停止。参考站点及素材必须是终端可达的内网资源。

## 发布前验收

发布前使用实际目标客户端验证安装、显式启用、MCP 和 Hook 注入、真实工具调用、页面渲染、导入、
编辑、保存与重开、禁用、升级和卸载；不能只检查安装记录或商店可见性。UI 插件的 `node` 服务必须由
TCode 0.0.16 及以上客户端的随包运行时实际启动，不能借用开发机的系统 Node 来证明新终端可运行。
开发技能通过命令工具提供的 `TCODE_NODE_EXECUTABLE` 与 `TCODE_NODE_RUN_AS_NODE` 显式调用同一解释器，
PowerShell 使用输出管道等待程序实际退出。不会修改系统 PATH 或替换用户项目自己选择的解释器。

Windows 视频包还需覆盖冷启动并发、中文和空格路径、运行时损坏、六类工具、两个网页模板的构建、
部署、重部署、进程关闭以及浏览器回录与转码。按 [零外联验证](egress-verification.md) 留存允许地址和
实际网络证据，注明浏览器、代理、连接采样与网卡层各自覆盖的范围。

管理员在 Hub 管理页的“插件市场”上传已经验收的 ZIP。也可使用 Hub 现有 `plugin add` 命令，参数以
`apps/tcode-hub` 当前帮助为准。上传后回读正式清单，核对版本和 SHA-256，并从正式 Hub 使用真实客户端
安装；本地同名包优先于官方镜像条目。无需停用其它官方镜像或修改终端的互联网开关。
