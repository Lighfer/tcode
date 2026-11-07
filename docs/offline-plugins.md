# Hub 离线插件准备与验收

Hub 的内容插件继续通过现有插件市场安装和管理，分发包由管理员在可访问固定源码资源的开发环境准备，
终端不连接 npm、PyPI、GitHub 或字体 CDN。产品规则见 [离线插件规格](../apps/tcode-hub/offline-plugins.spec.md)。

## 内置办公插件的生产依赖

Documents、PDF、Presentations、Spreadsheets 随桌面提供查看器、MCP 服务和完整生产技能。查看器的解析库、字体、脚本、WASM 与许可证由构建打进各插件 dist，查看、搜索和定位不要求用户另装 Python、npm 库或 LibreOffice。生产技能会调用本机程序；这些程序没有随四包安装，不能把“查看器可用”解释为全部生成、转换或重算工具已具备。

| 生产路径                            | 需要在本地准备的依赖                                                                                                                                                 | 缺失时的边界                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Word 新建                           | 正式 routes/create.md 要求 Node（或 Bun）与 docx npm 库，加载 docx-js-core 后运行 generate.js；python-docx 不替代这条默认路线                                        | 缺 docx npm 库就报告 Word 新建不可用，即使 Python 已有 python-docx       |
| Word 受修订编辑与批注               | Python 3.11+、defusedxml；内置 document.py 与 utilities.py 实际使用 defusedxml.minidom/sax，postcheck/add_toc 的基础路径为标准库；python-docx 仅供技能另列的简单操作 | 缺所选脚本模块返回明确错误，不把未使用的 lxml 或其它格式库当成默认前置   |
| PDF 生成、合并、抽取与检查          | Python、reportlab、pypdf；文本/表格抽取按命令另需 pdfplumber，页面图像可用 PyMuPDF（import fitz）或本地 Poppler pdftoppm                                             | 缺失依赖不能报告已生成页面图、检查通过                                   |
| PDF 表单与外观                      | pikepdf 与 PyMuPDF；使用覆盖原文字符的本地字体                                                                                                                       | 缺少工具或字形时停止，不自动改写原文                                     |
| PowerPoint 生成、编辑               | 按本技能自身路线：从零 JS 示例使用 Node/pptxgenjs；原生模板继承及文字编辑使用 python-pptx 或原 OOXML；技能描述也允许 Python 生成。读取结构按所选命令可用 markitdown  | 选择的路线缺库就报告该路径不可用，不能据 Python 编辑通过宣称 JS 路线可用 |
| Excel 生成、编辑                    | Python 与 openpyxl；需要图像时准备 Pillow                                                                                                                            | 写入公式不是重算证明                                                     |
| Office 转 PDF／页面渲染、Excel 重算 | 本地 LibreOffice（soffice）及字体；PDF 页面图另需上述 PyMuPDF 或 Poppler                                                                                             | 未运行转换、渲染或重算时明确保留未完成项                                 |
| 特定 HTML／TeX 版式路线             | 本地已准备的 Chromium/Playwright及其浏览器，或 Tectonic及完整本地资源缓存；只在实际选择该路线时需要                                                                  | 不自动下载浏览器、字体或TeX资源，不将这些可选路线变成全部办公的前置      |

管理员应在可访问批准依赖源的准备机器固定版本，提供完整 npm 依赖目录、匹配终端 Python 版本及 Windows x64 的 wheels，以及 LibreOffice／Poppler／字体的离线介质。终端只从这些介质或内网批准来源准备；可用 pip --no-index --find-links <离线wheel目录> 安装到用户或项目虚拟环境。Node 库优先放用户项目 node_modules；共享离线目录可通过本进程 NODE_PATH 指定。为当前进程设置解释器和 soffice 的 PATH，不覆盖全局 PATH，也不借用其他机器或 Codex 的缓存。

各插件根目录的 node scripts/check-offline-env.mjs 输出实际解释器、Python／Node 模块、soffice、页面工具、capabilities 与 missing；缺项退出码为1，没有自动安装。它是能力预检，仍须执行所选技能命令验证实际输入。SKILL 顶部离线规则优先于保留的上游在线安装示例。docx/setup.sh 与 xlsx/setup.sh 应只调用同一预检并透传退出码，不能固定成功或固定失败。

本轮生产QA使用 Node24.14.0/docx9.5.1、Python3.12.14、python-docx1.2.0、python-pptx1.0.2、openpyxl3.1.5、reportlab4.4.9、pypdf6.10.0、pdfplumber0.11.9、Pillow13.0.0、lxml6.1.1、defusedxml0.7.1、pikepdf10.1.0、PyMuPDF1.26.7，以及仅提取到任务目录的 LibreOffice25.8.7。这是本轮已用环境，不是所有版本组合或用户端已自动具备的证明；没有将这些QA依赖加入产品锁或桌面安装器。最终源码还原与包验证须清除QA环境注入，分别验证查看器自包含、缺生产依赖时的真实错误和配置好本地工具后的生产路径。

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

默认输出为 `.agent-runtime/approval-plugins/build/latest`。`ui-plugins.json` 和 `video-plugin.json`
记录实际版本、长度和摘要，`work` 为可再生的构建中间数据。UI打包器遇到已有异字节ZIP会拒绝覆盖，
因为原目录可能仍是升级或回退基线。发布新版本时显式选择独立输出目录；不要删除旧包来消除该错误。
第一个位置参数选择输出目录，UI入口后续位置参数可限定插件名称，例如：

```powershell
node scripts/offline-plugins/package-ui.mjs .agent-runtime/offline-ui-0.0.18 wordcraft photocraft
```

未指定插件名称时仍生成全部UI插件。输出目录应位于 `.agent-runtime`。

UI 范围为 Excalidraw、PhotoCraft、VectorCraft、PDFCraft、DesignCraft、WordCraft、
GridCraft、DeckCraft、CADCraft、SoundCraft 和 MCP 页面开发技能。修改后的包使用独立版本及来源记录，
不覆盖已经发布的同名同版本归档。本次不集成 OpenPencil；连同视频插件共十二项。

九个Craft编辑器的初始化修复版为 `0.2.6-tcode.1`，旧 `0.2.5-tcode.1` 保留用于回退和升级验证。
新包从Git固定原版归档和 `scripts/offline-plugins/craft-initialization.mjs` 生成，来源记录包含原panel和
适配后panel的SHA-256。失效的历史文件URI仍显示错误，但不再阻止当前MCP自动化连接；随后用原
`open_editor` 打开当前工作区文件，正常完成连接和权限确认后才可保存。SDK/WASM启动失败、未授权、
连接超时等其它失败没有被跳过或自动重试。更新不会主动启用已禁用插件，也不保证恢复未保存的画布。

本批开发技能附带的是 Windows x64 版构建工具；其它系统需要另外准备对应平台的完整工具包，不能在终端
通过联网安装来补齐。界面服务的脚本与 WASM 可跨平台，不等于已经完成其它系统的运行和构建验收。

## Windows 视频运行环境

video2code 完整包仅支持 Windows x64，包含 Python、Node/npm、FFmpeg/FFprobe、媒体库与网页模板依赖。
终端不要求预装这些程序。首次启用在插件数据目录解开内层运行环境，两个 MCP 共用文件锁和就绪标记；
完整校验通过后在运行目录写入 `.verified.json`，登记每个运行文件的大小与修改时间。之后的启动只比对这些
元数据（约 3.2 万个文件约 1.5 秒）；文件缺失、大小或修改时间变化、登记损坏时回到逐文件 SHA-256 校验
（约 30 秒），校验失败仍明确报错。需要强制完整校验时，移除 `<插件数据目录>\runtime\<摘要前缀>` 下的
`.verified.json`。不要把该数据目录或构建缓存复制回固定源码输入。

SessionStart 会在当前工作区写入 `.v2c/` 指针文件（插件目录与数据目录）：命令行工具不继承插件环境变量，
离线启动器只能从工作区找到入口，所以指针不能放进数据目录。指针文件含本机绝对路径，`.v2c/.gitignore`
只忽略这两个指针文件和它自己；切片、关键帧与网站构建产物是用户要的结果，仍按用户自己的 Git 配置处理，
不想提交时请自行把 `.v2c/` 加入忽略。该行为与上述运行环境登记一起从 `0.6.3-tcode.1` 起生效；已发布的
`0.6.2-tcode.1` 保持原字节，用于升级与回退验证。版本提升上游补丁号而不是只加大 `-tcode.N`，因为客户端更新比较器
会忽略预发布段，后者不会触发更新。

SessionStart 只输出入口和目录，不后台安装或预热。普通消息、网址、计划和结束检查不初始化完整环境；
收到真实本地视频后才加载媒体依赖读取时长。会话提供实际插件目录和数据目录，可在 PowerShell 中调用：

```powershell
& "<插件目录>\runtime\python\python.exe" -X utf8 -B "<插件目录>\scripts\bootstrap.py" "<插件目录>" "<插件数据目录>" env-check
```

其它子命令为 `init-webapp`、`relink`、`build`、`python`、`node`、`ffmpeg` 和 `ffprobe`。
网页初始化只接受空目录，不执行 Git 操作或依赖安装；新增依赖由管理员更新固定完整包。全栈开发技能使用
随包 Express 与 Node 内置 SQLite。部署只监听回环，子进程确认自身就绪后返回网址，重部署复用网址，
MCP 关闭后服务随之停止。参考站点及素材必须是终端可达的内网资源。

## Craft 插件工具的已知行为

下列行为是 0.0.18 功能测试在上游 Craft 工具里观察到的。插件包是固定输入，TCode 不修改上游字节，这里只作使用提示；
每项只来自一次会话里的工具返回，没有穷举，也没有向上游确认。

- CADCraft 的 `render` 传入 `path` 不会写文件，只返回图片，也不报错；需要文件时用 `save` 导出 PNG。
- Wordcraft 的 `select_text`、`type_text` 等文本偏移按 UTF-8 字节计，一个常用汉字占 3 字节；含中文的文档先用 `get_text` 取偏移再选区，不要按字符数估算。
- SoundCraft 混音导出的 `fold_down` 只接受 `stereo`，传 `mono` 会被拒绝；需要单声道时在导出后自行处理。
- DeckCraft 导入只含 Blank 版式的 pptx 后，`add_slide` 传 `title`、`titleOnly` 返回 `no layout`，错误里没有列出可用版式，传 `blank` 才成功。
- DesignCraft 默认导出 PNG 时中文显示为方块；按工具说明改用中文字体后正常。
- GridCraft 的 `filter` 在两次相似调用里结果不同：`D1:E4`、列 `D` 返回 `no filter`，`A1:B4`、列 `A` 隐藏了 1 行。两次的数据内容不同，没有逐项核对，不能断定是缺陷。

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
