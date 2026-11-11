# ZCode 3.16.3 / 3.17.2 与 TCode 对照分析

本次把全部适用功能、修复和已确认关联变化纳入同一同步清单。本文保留批准前只读分析快照及其基线证据；当前已批准并开始实施，Sites/Image Search排除，迁移已完成。执行状态、成本和实际验收以实施计划、sources.execution与验收记录为准，不能把下列基线缺陷描述当作当前已修复证明。对应[实施计划](upstream-sync-3.17.2.plan.md)和[结构化来源](upstream-sync-3.17.2.sources.json)。

## 基线、来源与归因

TCode HEAD `cd0847826dea0d1202053ded2ee5d0054a7d5646`，版本0.0.17；本轮freshness通过，与origin/main同头。官方[3.16.2](https://github.com/zai-org/ZCode/commit/3c5b227649371507ddc4eb46ac5133afe6db1cab) → [3.17.1中间快照](https://github.com/zai-org/ZCode/commit/a60ba6a7e5a06742270ca605f5d2cc2766afa7e1) → [3.17.2](https://github.com/zai-org/ZCode/commit/a9fe401eede6e6e5e01be9048679c206fe6f02d9)的package.json版本已核。没有独立3.16.3公开快照，不能把中间快照冒称3.16.3，首次可见也不等于独立修复提交。

[官网更新说明](https://zcode.z.ai/cn/changelog)为70条功能/修复及1条系统要求：3.16.3共26条，3.17.2共44条加1条系统要求。下表原文逐条保留，跨域重复认领不增加数量；另有28项关联变化及16内置/12 Hub插件。

## 本轮纠正与边界

- 新能力在本地尚缺不是排除理由。文档查看器、共进程、根会话、推荐启动区、图片标注、批量项目管理、全部更新、未读筛选等均纳入。
- 手机终端条目包含现有PC通用保活服务重绑缺陷，纳入；不新增手机ghost预测/229键专项。紧凑搜索适配当前SSH/WSL/Docker事实；官方常驻服务stop/restart无等价owner，不把disconnect冒称该动作。
- 个性化用户AGENTS编辑与受管system-role并非同一owner，前者新UI纳入而不覆盖后者。
- Computer Use新原生输入已由有效签名Windows实物确认，placeholder不能证明native，但来源不再阻塞。
- **官网“无进展自动结束”与公开代码仅产生hint有差异。** 采用真实官方提示机制，不虚构自动硬停。
- **组件丢失重建尚无唯一官方hunk，MCP草稿配置名称尚无唯一公开映射。** 已证关联能力与必要调查保留，不能称本地已覆盖。
- Sites含静态、Node24、Python3.12，完整内网方案18–30人日；静态6–10仅子集，不称等效。

## 官网逐条总表

| 版本/官网源行 | 官网原文                                                                                                                               | 处理                                             | 工作组                                                |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------- |
| 3.16.3 / 63   | 帮助菜单新增复制设备号功能，反馈问题更方便。                                                                                           | 同步                                             | 帮助、文件树、未读、市场返回与托盘                    |
| 3.16.3 / 64   | 登录链接无法自动打开时，可复制后手动完成登录。                                                                                         | 不适用                                           | 明确架构/信任边界                                     |
| 3.16.3 / 65   | 每个会话的文档查看状态相互独立，多窗口互不干扰。                                                                                       | 同步                                             | 四办公插件、office-runtime与预览衔接                  |
| 3.16.3 / 66   | 文档类插件改为共用一个进程，同时打开多个文档时占用更低。                                                                               | 同步                                             | 四办公插件、office-runtime与预览衔接                  |
| 3.16.3 / 67   | 插件后台保留时长增加上限，减少资源浪费。                                                                                               | 同步                                             | 插件全部更新、后台保留与Hub推荐启动区                 |
| 3.16.3 / 70   | 子代理可以正确查看当前会话已打开的文档。                                                                                               | 同步                                             | 四办公插件、office-runtime与预览衔接                  |
| 3.16.3 / 71   | 内置组件文件丢失时可自动重建，不再持续报错。                                                                                           | 证据缺口，保留调查与验收                         | 缓存EXDEV与组件缺失恢复调查                           |
| 3.16.3 / 72   | 关闭最后一个终端标签时会真正结束后台进程。                                                                                             | 同步                                             | 保活终端代理重绑                                      |
| 3.16.3 / 73   | 修复长文本或输入法输入时输入框卡顿的问题。                                                                                             | 同步                                             | IME发布与草稿真实快照                                 |
| 3.16.3 / 74   | 切换任务时未上屏的输入法草稿不再丢失。                                                                                                 | 同步                                             | IME发布与草稿真实快照                                 |
| 3.16.3 / 75   | 对话中不再显示残留的空白工具调用卡片。                                                                                                 | 同步                                             | 插件全部更新、后台保留与Hub推荐启动区                 |
| 3.16.3 / 76   | 被中断的对话不再显示未读提醒。                                                                                                         | 同步                                             | 帮助、文件树、未读、市场返回与托盘                    |
| 3.16.3 / 77   | 优化远程连接失败原因，不再只提示超时。                                                                                                 | 同步                                             | SSH/WSL/Docker故障与退出结算                          |
| 3.16.3 / 78   | 修复远程连接部分兼容性问题。                                                                                                           | 同步                                             | SSH/WSL/Docker故障与退出结算                          |
| 3.16.3 / 79   | 优化远程会话发消息延迟问题。                                                                                                           | 官方Source身份缓存根因不适用；保留发送时序回归   | SSH/WSL/Docker故障与退出结算                          |
| 3.16.3 / 80   | 远程目录读取失败时，本地项目列表保持可见。                                                                                             | 已有等价覆盖，纳入回归                           | SSH/WSL/Docker故障与退出结算                          |
| 3.16.3 / 81   | 修复手机远控终端问题。                                                                                                                 | 同步通用终端修复                                 | 保活终端代理重绑                                      |
| 3.16.3 / 82   | 修复只打开远程项目时无法测试模型的问题。                                                                                               | 同步                                             | SSH/WSL/Docker故障与退出结算                          |
| 3.16.3 / 83   | 文件树恢复显示在预览区左侧。                                                                                                           | 同步                                             | 帮助、文件树、未读、市场返回与托盘                    |
| 3.16.3 / 84   | 侧栏插件列表优先显示已安装的插件。                                                                                                     | 同步官方推荐启动区与installed优先                | 插件全部更新、后台保留与Hub推荐启动区                 |
| 3.16.3 / 85   | 插件市场修复多处界面问题，返回操作更清晰。                                                                                             | 同步适用界面修复，返回保留等价入口               | 帮助、文件树、未读、市场返回与托盘                    |
| 3.16.3 / 86   | 更新说明气泡支持悬停，方便查看完整内容。                                                                                               | 已有等价根机制，显式固定官方hover契约并验收      | 帮助、文件树、未读、市场返回与托盘                    |
| 3.16.3 / 87   | 打开本地文件夹时会被正确识别为项目。                                                                                                   | 同步原子复用并保留本地共享目录语义               | 完整项目批量管理、清理与目录/新任务修复               |
| 3.16.3 / 88   | 重启后恢复会话时子目录不再丢失。                                                                                                       | 已有等价覆盖，纳入回归                           | 完整项目批量管理、清理与目录/新任务修复               |
| 3.16.3 / 89   | 修复多个会话同时写入时数据可能异常的问题。                                                                                             | 同步                                             | SQLite同步事务、列级PATCH与恢复                       |
| 3.16.3 / 90   | 修复容器环境下官方插件缓存无法更新的问题。                                                                                             | 同步                                             | 缓存EXDEV与组件缺失恢复调查                           |
| 3.17.2 / 13   | 新增 ZCode Sites 官方插件，支持一键部署网站                                                                                            | 本轮由用户明确排除                               | 完整内网Sites静态、Node24与Python3.12                 |
| 3.17.2 / 14   | 插件管理支持一键全部更新                                                                                                               | 同步                                             | 插件全部更新、后台保留与Hub推荐启动区                 |
| 3.17.2 / 15   | 新增 Kimi K3.1 Pro、MiniMax M3.1 Flash 等模型配置项                                                                                    | 同步所有适用模型与供应商规则                     | 全部适用模型模板和能力规则                            |
| 3.17.2 / 16   | 文档查看器按会话隔离，多个文档插件共用进程降低占用                                                                                     | 同步（与3.16.3文档三条合并）                     | 四办公插件、office-runtime与预览衔接                  |
| 3.17.2 / 17   | 图片预览支持标注编辑并作为附件发送                                                                                                     | 同步                                             | 图片标注、整卡预览、文件定位与卡片刷新                |
| 3.17.2 / 18   | 新增未读任务筛选                                                                                                                       | 同步                                             | 帮助、文件树、未读、市场返回与托盘                    |
| 3.17.2 / 19   | 设置页可批量管理项目，删除时可同时清理数据                                                                                             | 同步                                             | 完整项目批量管理、清理与目录/新任务修复               |
| 3.17.2 / 20   | 设置页统一远程数据同步功能                                                                                                             | 存在问题                                         | 统一远程数据同步：六类双向比较/显式导入与模型配置状态 |
| 3.17.2 / 21   | 远程设备改为紧凑的可搜索列表                                                                                                           | 存在问题                                         | 紧凑连接搜索                                          |
| 3.17.2 / 22   | 远程设备菜单支持停止、重启远端服务                                                                                                     | 不适用                                           | 明确架构/信任边界                                     |
| 3.17.2 / 23   | 工作流因配额暂停后，配额重置时自动继续运行                                                                                             | 存在问题                                         | 工作流配额到期恢复                                    |
| 3.17.2 / 24   | Computer Use 新增多会话光标                                                                                                            | 同步官方实物能力，原生功能仍需真实运行验收       | 官方Computer Use新输入、三修复与多光标                |
| 3.17.2 / 25   | 未安装 Node 的电脑上 MCP 服务器也能正常启动                                                                                            | 存在问题                                         | MCP离线Node、诊断、隔离与取消                         |
| 3.17.2 / 26   | 预览卡片整卡点击即可直接打开                                                                                                           | 同步                                             | 图片标注、整卡预览、文件定位与卡片刷新                |
| 3.17.2 / 27   | 新增 MCP 配置界面（草稿版）                                                                                                            | 官网名称未唯一归因；已证草稿App和MCP设置改进纳入 | 草稿MCP App和授权首发                                 |
| 3.17.2 / 28   | 文件卡片、正文链接和打开菜单支持「在 Finder/资源管理器中打开」并定位到文件                                                             | 同步                                             | 图片标注、整卡预览、文件定位与卡片刷新                |
| 3.17.2 / 30   | 配置文件损坏时不再被覆盖，避免数据丢失                                                                                                 | 存在问题                                         | 坏配置保护与无项目迁移                                |
| 3.17.2 / 31   | 未打开项目时也能完成用户级数据迁移                                                                                                     | 存在问题                                         | 坏配置保护与无项目迁移                                |
| 3.17.2 / 32   | 父子技能现在会一起同步，不再遗漏                                                                                                       | 存在问题                                         | 统一远程数据同步：六类双向比较/显式导入与模型配置状态 |
| 3.17.2 / 33   | 长对话的流式回复卡顿明显减少                                                                                                           | 同步                                             | 长会话历史/尾轮分区渲染                               |
| 3.17.2 / 34   | 修复部分远程兼容性问题                                                                                                                 | 存在问题                                         | SSH/WSL/Docker故障与退出结算                          |
| 3.17.2 / 35   | 回复被安全策略拦截时快速报错，不再反复重试                                                                                             | 存在问题                                         | 过滤终止、服务端工具轮与历史归一化                    |
| 3.17.2 / 36   | 模型内置工具的调用过程和结果可完整显示                                                                                                 | 存在问题                                         | 过滤终止、服务端工具轮与历史归一化                    |
| 3.17.2 / 37   | 无进展的重复执行会自动结束并提示                                                                                                       | 存在问题                                         | REPL可信账本与无进展提示                              |
| 3.17.2 / 38   | 错峰套餐到期后不再自动续费                                                                                                             | 不适用                                           | 明确架构/信任边界                                     |
| 3.17.2 / 39   | Windows 窗口被其他程序遮挡后恢复正常显示                                                                                               | 同步                                             | Electron44、平台图标/语言与最终包裁剪                 |
| 3.17.2 / 40   | 删除项目后可正常新建任务                                                                                                               | 同步                                             | 完整项目批量管理、清理与目录/新任务修复               |
| 3.17.2 / 41   | 修复 macOS 安装包丢失中英文语言资源的问题                                                                                              | 同步                                             | Electron44、平台图标/语言与最终包裁剪                 |
| 3.17.2 / 42   | 安装包体积明显减小                                                                                                                     | 同步适用打包裁剪                                 | Electron44、平台图标/语言与最终包裁剪                 |
| 3.17.2 / 43   | 浏览器附件链接不再被反复下载                                                                                                           | 同步                                             | 下载识别、提交URL恢复与guest重绑                      |
| 3.17.2 / 44   | 微信自动化任务的结果推送恢复正常                                                                                                       | 不适用；官方修复归因仍有缺口                     | 明确架构/信任边界                                     |
| 3.17.2 / 45   | 修复会话切换与恢复时的归属问题，避免串到其他会话                                                                                       | 存在问题                                         | 会话归属与完整资源关闭                                |
| 3.17.2 / 46   | 修复 Windows 64 位安装包可能混入不兼容组件的问题                                                                                       | 同步官方通用平台裁剪及产物验收                   | Electron44、平台图标/语言与最终包裁剪                 |
| 3.17.2 / 47   | 托盘图标不再显示未读红点，未读状态仍可在任务栏查看                                                                                     | 同步                                             | 帮助、文件树、未读、市场返回与托盘                    |
| 3.17.2 / 48   | 修复计划模式下可能放行高风险操作的问题                                                                                                 | 存在问题                                         | 权限、脚本和子代理继承                                |
| 3.17.2 / 49   | 子任务权限与主会话保持一致，计划模式下同样受限                                                                                         | 存在问题                                         | 权限、脚本和子代理继承                                |
| 3.17.2 / 50   | 限制本地网页预览可访问的范围，提升安全性                                                                                               | 存在问题                                         | HTML目录授权边界                                      |
| 3.17.2 / 51   | MCP 启动失败时显示更具体的原因和解决办法                                                                                               | 存在问题                                         | MCP离线Node、诊断、隔离与取消                         |
| 3.17.2 / 52   | 收紧 MCP 设置检测权限，仅限已注册的工作区                                                                                              | 不适用                                           | 明确架构/信任边界                                     |
| 3.17.2 / 53   | 自定义命令中的脚本改为经权限确认后执行                                                                                                 | 存在问题                                         | 权限、脚本和子代理继承                                |
| 3.17.2 / 54   | 修复 Windows 上插件命令路径导致脚本出错的问题                                                                                          | 存在问题                                         | 权限、脚本和子代理继承                                |
| 3.17.2 / 55   | 修复 Windows 上部分文件无法用默认应用打开的问题                                                                                        | 本地现有默认打开等价，新增关联体系时带入官方修复 | Electron44、平台图标/语言与最终包裁剪                 |
| 3.17.2 / 56   | 修复 macOS 上部分应用图标显示空白的问题                                                                                                | 同步                                             | Electron44、平台图标/语言与最终包裁剪                 |
| 3.17.2 / 57   | 修复产物卡片偶尔不刷新的问题                                                                                                           | 同步                                             | 图片标注、整卡预览、文件定位与卡片刷新                |
| 3.17.2 / 10   | macOS平台本版本及以后版本基于 Electron 44（Chromium 152），最低系统要求为 macOS 13 (Ventura)。macOS 12 (Monterey) 及更早版本不再支持。 | 纳入独立升级工作包，需确认平台支持取舍           | Electron44、平台图标/语言与最终包裁剪                 |

## 每条证据、采用方式与验收

### 3.16.3：帮助菜单复制设备号

**同步。** 新增功能，本地帮助菜单无复制设备号；平台已有稳定设备号接口

官网原文：帮助菜单新增复制设备号功能，反馈问题更方便。

官方：[packages/ui/src/WorkspaceHelpMenuButton.tsx:74](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WorkspaceHelpMenuButton.tsx#L74)；[packages/ui/src/WorkspaceHelpMenuButton.tsx:75](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WorkspaceHelpMenuButton.tsx#L75)。

本地：`packages/ui/src/WorkspaceHelpMenuButton.tsx:1`；`packages/shared/src/platform.ts:1021`；`packages/desktop/src/renderer/src/desktopPlatform.ts:166`。

采用与适配：取官方 handler/menu/i18n 小块，保留 TCode 菜单和平台能力；无需账号、遥测或联网。

定制关系/纠正：旧稿“建议”改为本次同步范围。官方精确handler为75行；保留TCode桌面显隐与Hub更新菜单，不恢复社群/反馈外联。

验收：桌面菜单复制后与 platform.getDeviceId 一致；无可用剪贴板时明确失败。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未实际操作剪贴板。

### 3.16.3：复制官方登录链接

**不适用。** 本地 WelcomeScreen 只有 API Key/跳过，官方 OAuth 登录链接不存在

官网原文：登录链接无法自动打开时，可复制后手动完成登录。

官方：[packages/ui/src/WelcomeScreen.tsx:251](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WelcomeScreen.tsx#L251)；[packages/ui/src/WelcomeScreen.tsx:421](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WelcomeScreen.tsx#L421)；[packages/ui/src/WelcomeScreen.tsx:254](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WelcomeScreen.tsx#L254)。

本地：`packages/ui/src/WelcomeScreen.tsx:1`。

采用与适配：保留 API Key 入口，不恢复官方账号/OAuth。

定制关系/纠正：本地只有API Key与跳过登录；该复制链接功能专属于已移除账号链。官方handler实际254行，不是旧稿251行。

验收：后续同步回归 officialMcpInert/账号惰性守卫；登录页不出现官方 OAuth。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态入口核实。

### 3.16.3：文档查看状态按会话隔离

**同步。** 本地尚无官方office-runtime；这是待引入的新能力，缺少既有实现不能作为排除理由。官方共享解析缓存与按根会话的查看状态可离线采用。

官网原文：每个会话的文档查看状态相互独立，多窗口互不干扰。

官方：[apps/zcode-cli/packages/office-runtime/src/adapters/server.ts:101](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/office-runtime/src/adapters/server.ts#L101)；[apps/zcode-cli/packages/office-runtime/src/app/documents.ts:275](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/office-runtime/src/app/documents.ts#L275)。

本地：`apps/tcode-cli/packages/document-skills-plugin/.tcode-plugin/plugin.json:1`。

采用与适配：引入官方四类文档插件及office-runtime、真实资源与构建入口；通过现有Hub插件分发和Plugin UI接入。按sessionOf(root_session_id优先)隔离文档、页码、选区，衔接已有Office/PPTX预览，不整文件覆盖本地预览。

定制关系/纠正：旧稿“不适用：办公MCP未采用”错误地用能力缺失排除了新功能。插件代理已确认完整真实实现和离线资源，纳入同步。

验收：两会话同文档/不同文档查看位置独立；多窗口不串状态；共享解析缓存；关闭一个会话不销毁另一个文档；真实离线文档可解析、搜索、定位、截图、引用。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。无办公 MCP 路径；现有预览跨会话是否另有问题未实际复现。

### 3.16.3：办公文档 MCP 进程复用

**同步。** 本地聚合document-skills没有MCP；官方四插件真实实现可共享每工作区进程，不要求恢复官方账号。

官网原文：文档类插件改为共用一个进程，同时打开多个文档时占用更低。

官方：[apps/zcode-cli/packages/documents-plugin/.zcode-plugin/plugin.json:24](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/documents-plugin/.zcode-plugin/plugin.json#L24)；[apps/zcode-cli/packages/pdf-plugin/.zcode-plugin/plugin.json:24](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/pdf-plugin/.zcode-plugin/plugin.json#L24)；[apps/zcode-cli/packages/adapters/src/mcp/pool.ts:629](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/pool.ts#L629)。

本地：`apps/tcode-cli/packages/document-skills-plugin/.tcode-plugin/plugin.json:1`。

采用与适配：采用官方四插件workspace隔离配置与pool策略，保留workspaceIdentity作为工作区键；文档状态必须先按根会话隔离，再启用共享进程；仅加载单插件时不强起全部进程。

定制关系/纠正：旧稿排除改为与文档查看器成组同步，不把“多个插件共用进程”误写成所有办公插件全局只剩一个进程。

验收：同一工作区多个会话复用每插件MCP进程；不同身份即使cwd相同也不复用；会话状态独立；退出工作区能回收；记录实际进程数量和离线功能。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。不声称进程占用改善；未测试不存在的MCP路径。

### 3.16.3：插件后台页面保留上限

**同步。** 本地 registry 直接交给 sandboxPages，无官方后台数量/空闲回收控制

官网原文：插件后台保留时长增加上限，减少资源浪费。

官方：[packages/ui/src/plugin-ui/app/pluginUiBackgroundRetention.ts:8](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/app/pluginUiBackgroundRetention.ts#L8)；[packages/ui/src/plugin-ui/adapters/pluginUiPageRegistry.ts:4](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/pluginUiPageRegistry.ts#L4)；[packages/ui/src/plugin-ui/adapters/pluginUiManagedPage.ts:122](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/pluginUiManagedPage.ts#L122)。

本地：`packages/ui/src/plugin-ui/adapters/pluginUiPageRegistry.ts:1`。

采用与适配：复用官方 retention 类及 registry/managedPage 的必要接线；保留 TCode clearNetworkPages、页面绑定和资源owner；实际依赖字段通过现有 plugin-ui bridge 扩展，禁止直接整体覆盖目录。

定制关系/纠正：旧稿建议改同步。精确条件为后台running页超过4、候选非可见非busy且30分钟无活动，三者共同满足；并非所有后台页统一30分钟回收。保留Gen UI原5分钟策略及本地clearNetworkPages。

验收：可见页面不回收；后台页面超4且空闲30分钟可回收；运行中不被错误复用；再次打开可恢复；任务关闭释放。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。确认策略缺失，未测量当前内存泄漏或进程数量。

### 3.16.3：子代理读取主会话已打开文档

**同步。** 本地MCP meta只有session_id，当前办公消费者缺失；引入官方文档查看器后须同时移植根会话生产与消费，避免子代理建立独立查看状态。

官网原文：子代理可以正确查看当前会话已打开的文档。

官方：[apps/zcode-cli/packages/office-runtime/src/adapters/server.ts:101](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/office-runtime/src/adapters/server.ts#L101)；[apps/zcode-cli/packages/adapters/src/mcp/index.ts:2361](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/index.ts#L2361)。

本地：`apps/tcode-cli/packages/adapters/src/mcp/index.ts:2296`；`apps/tcode-cli/packages/document-skills-plugin/.tcode-plugin/plugin.json:1`。

采用与适配：采用官方MCP tools/call metadata的root_session_id和trace根会话传播及office-runtime消费者；不把任意第三方MCP强制归并为根会话。

定制关系/纠正：旧稿以无消费者排除；在本轮文档能力纳入后，该配套修复必须同组采用。

验收：主会话打开文档后子代理可读取和定位同一文档；独立会话不可读取；无root_session_id的旧客户端回退session_id；子代理权限沿主会话既有策略。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。现有其他自定义MCP是否按根会话归并属于其契约，非该条证明范围。

### 3.16.3：内置组件缺失时自动重建

**证据缺口，保留调查与验收。** 四类原函数隔离文件探针表明：TCode和官方目标均能恢复manifest缺失、非法JSON和合法但错误入口；marker当前但运行文件缺失时两者均未重建。因此不能用sourceManifestContents差异证明本地有该changelog同bug。

官网原文：内置组件文件丢失时可自动重建，不再持续报错。

官方：[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:138](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L138)；[apps/zcode-cli/packages/bootstrap/src/app/official-plugin-runtime.ts:56](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/official-plugin-runtime.ts#L56)；[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:485](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L485)。

本地：`apps/tcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:136`；`apps/tcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:219`；`apps/tcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:451`；`apps/tcode-cli/packages/bootstrap/src/app/official-plugin-runtime.ts:54`。

采用与适配：不把sourceManifest分支列为已确认必须移植；本次保留官方归因缺口。运行文件缺失是两边共同候选缺陷，后续若纳入应先按完整Agent集成确认，再决定是否需要补丁；不得将自写修复冒充官方现成修复。 真实Agent复现marker当前但运行文件缺失；若两端同缺陷则纳入必要补丁，注明不是已找到的官方修复。

定制关系/纠正：复核3c5→a60→a9的bundled-plugins差异只有EXDEV/降级与bundleBaseDirs；不能将EXDEV冒称“文件丢失重建”。旧运行目录probe是既有证据，本次未重跑；marker-current但文件缺失两端共同候选缺陷不得写成官方已修复或TCode已覆盖。纳入实施前最小真实Agent复现与官方机制追踪；若两端同缺陷则报告官方缺陷并单列本地必要补丁依据。

验收：损坏缓存可恢复，suppression/卸载不被重新启用；内网固定资源和HTTP MCP不被改成stdio；失败不覆盖原始原因。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。已执行8个原函数+真实隔离FS案例；锁、市场发布和原子写wrapper使用替身，未覆盖完整Agent/SEA/源资源门禁。官方无3.16.3独立提交，未找到唯一新增修复hunk。

### 3.16.3：关闭最后一个终端标签释放后台进程

**同步。** 本地最后标签只onClose收起面板，descriptor仍存在；TerminalSession不会卸载

官网原文：关闭最后一个终端标签时会真正结束后台进程。

官方：[packages/ui/src/Terminal.tsx:187](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/Terminal.tsx#L187)；[packages/ui/src/terminal/terminalPanelState.ts:107](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/terminalPanelState.ts#L107)。

本地：`packages/ui/src/Terminal.tsx:190`；`packages/ui/src/terminal/terminalPanelState.ts:111`。

采用与适配：直接移植官方两文件关闭标签相关hunk，保留本地workspace切换保活和关闭面板保活；PTY仍由TerminalSession唯一持有和dispose。

定制关系/纠正：本地代码明确把最后tab关闭定义为收起保活，与官网新契约相反；需先改spec，采用官方删除descriptor后提交关闭面板的顺序，真正关闭PTY与仅收起面板保持不同。

验收：单标签关闭descriptor清空且PTY实际退出；面板关闭、任务切换仍保活；多标签仅终止目标；重开懒建新PTY。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。已执行真实函数隔离探针：本地剩1session，官方剩0；尚未运行真实PTY/Electron。

### 3.16.3：长文本和输入法输入卡顿

**同步。** 本地每次dirty update全量序列化新旧editorState并同步onChange；composition标记仅跳过卡顿统计，不跳过序列化/React发布

官网原文：修复长文本或输入法输入时输入框卡顿的问题。

官方：[packages/ui/src/LexicalChatInput.tsx:823](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/LexicalChatInput.tsx#L823)；[packages/ui/src/LexicalChatInput.tsx:973](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/LexicalChatInput.tsx#L973)。

本地：`packages/ui/src/LexicalChatInput.tsx:841`；`packages/ui/src/LexicalChatInput.tsx:892`。

采用与适配：复用官方 publication helper、composition结束调度及onChange接线；保留 TCode mention/inlineReference 节点、离散更新及提交模型冻结。与草稿读取改动成组。

定制关系/纠正：本地updateListener在IME中仍比较序列化新旧内容；官方resolveTextContentPublication抑制组合中React发布并减少全量重复序列化。必须与草稿生命周期读取一起采用。

验收：长文本输入与中文IME组合时父级发布不随每次候选键线性增长；compositionend后正文、发送按钮和草稿一致；程序化插入/mention正常。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态确认热点，未做同条件性能计时，不能量化收益。

### 3.16.3：切任务保留未提交输入法草稿

**同步。** 本地snapshot只取textRef，官方改成取编辑器事实；当前本地未像官方延迟发布，不能仅凭textRef断言现有必丢，但采用上一条后不改会产生确定不一致

官网原文：切换任务时未上屏的输入法草稿不再丢失。

官方：[packages/ui/src/v4/ConversationComposer.tsx:973](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/ConversationComposer.tsx#L973)；[packages/ui/src/v4/ConversationComposer.tsx:984](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/ConversationComposer.tsx#L984)。

本地：`packages/ui/src/v4/ConversationComposer.tsx:833`。

采用与适配：取官方snapshot函数和必要生命周期flush小块；保留本地 workspaceIdentity草稿key、项目选择和发送配置冻结；不整文件替换。

定制关系/纠正：不能仅以当前textRef推断已发生丢失；但采用官方延迟发布后必须同步从editor读取草稿。切会话/关窗/提交前快照需按原scope写回，不能只改compositionend。

验收：中文组合中切任务、关窗、切工作区再返回，文本/editorState/mention一致；A任务草稿不写B。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。当前丢失未做UI复现；必要性明确来自新publication语义依赖。

### 3.16.3：移除残留空白工具卡片

**同步。** 本地PluginUiToolCallView缺inlineAllowed门控，fullscreen-only页面仍进入inline卡；SendMessage摘要回退和ToolSearch标题也缺少官方处理

官网原文：对话中不再显示残留的空白工具调用卡片。

官方：[packages/ui/src/plugin-ui/adapters/usePluginUiToolCallModel.ts:207](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/usePluginUiToolCallModel.ts#L207)；[packages/ui/src/plugin-ui/components/PluginUiToolCallBlock.tsx:20](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/components/PluginUiToolCallBlock.tsx#L20)；[packages/ui/src/ToolCallBlocks/renderers/send-message.tsx:64](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/ToolCallBlocks/renderers/send-message.tsx#L64)。

本地：`packages/ui/src/plugin-ui/components/PluginUiToolCallBlock.tsx:17`；`packages/ui/src/plugin-ui/adapters/usePluginUiToolCallModel.ts:182`。

采用与适配：按官方能力握手→投影→视图的小块移植，不照抄新卡片装饰布局。ToolSearch仅当本地保留对应renderer路径时移植标题，不恢复工具搜索产品能力。

定制关系/纠正：适用的inline显示能力门控、SendMessage摘要回退与仍可达的工具标题一并核对；不因新卡片布局复杂就裁掉功能。工具搜索已移除时不恢复该产品入口。

验收：fullscreen-only、inline-only、未握手、侧栏接管、取消工具和无摘要SendMessage均有正确内容/回退；无空白壳。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态确认capability门控缺失；未实际渲染各插件。

### 3.16.3：被中断会话不产生未读提醒

**同步。** 本地把completedInterrupted和completedSuccess共同映射background_terminal；官方提前排除主动中断

官网原文：被中断的对话不再显示未读提醒。

官方：[packages/services/src/zcode-agent/zcodeTaskIndexSyncer.ts:191](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/zcode-agent/zcodeTaskIndexSyncer.ts#L191)。

本地：`packages/services/src/tcode-agent/tcodeTaskIndexSyncer.ts:192`。

采用与适配：取官方中断分支，保留TCode未读权威、run owner和logger；不改任务栏/托盘产品策略。

定制关系/纠正：官方仅取消completedInterrupted未读信号，仍保留terminal/completed收口；不得把中断当非终态。

验收：主动停止/被新消息打断/新建任务中断均不增加未读；后台成功、失败和待确认仍按既有规则提醒。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态分支证明，未做桌面角标操作。

### 3.16.3：远程连接错误原因更具体

**同步。** 本地sshAuth把已建立连接后的client-timeout同样称握手超时，缺阶段/动态口令分类

官网原文：优化远程连接失败原因，不再只提示超时。

官方：[packages/server/src/remote/sshAuth.ts:95](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/sshAuth.ts#L95)；[packages/server/src/remote/sshAuth.ts:129](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/sshAuth.ts#L129)；[packages/server/src/remote/ssh-backend.ts:118](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/ssh-backend.ts#L118)。

本地：`packages/server/src/remote/sshAuth.ts:81`；`packages/server/src/remote/ssh-backend.ts:107`。

采用与适配：移植官方server分类和错误透传小块；保留私钥口令识别、安全日志、workspace identity及凭据保存顺序；不引入Source Server架构作为前置条件。若引入公共错误码必须同步shared错误契约。

定制关系/纠正：错误分类需要established与交互认证上下文，不只替换文案；保留脱敏、凭据与identity边界。

验收：握手超时、已连接后无响应、认证失败、需动态口令和主动取消可区分；不打印凭据。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。已验证本地与官方代码分支；未连真实SSH故障环境。

### 3.16.3：远程连接兼容性修复

**同步。** 本地缺连接中dispose收口、WSL身份哨兵解析、信号退出码归一化；不把官方所有远程重构都归入该模糊条目

官网原文：修复远程连接部分兼容性问题。

官方：[packages/server/src/remote/ssh-backend.ts:644](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/ssh-backend.ts#L644)；[packages/server/src/remote/wsl-backend.ts:53](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/wsl-backend.ts#L53)；[packages/server/src/remote/closeEvent.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/closeEvent.ts#L1)。

本地：`packages/server/src/remote/ssh-backend.ts:598`；`packages/server/src/remote/wsl-backend.ts:348`；`packages/server/src/remote/docker-backend.ts:206`。

采用与适配：按官方连接终态、WSL解析和closeEvent必要hunk移植；保留TCode三次exec探测、远端身份协议与内网资产来源，不抄远端常驻服务/Source Server整套。

定制关系/纠正：官网表述笼统，已确认的连接终态收口、WSL哨兵、signal退出码归一纳入；不能把所有Source Server重构都算成此条修复。

验收：SSH握手中取消/释放Promise最终拒绝；WSL欢迎输出不污染身份；被signal终止非成功；旧SSH/WSL/Docker入口不退化。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态缺陷确认；具体平台运行尚未覆盖。

### 3.16.3：远程发送延迟优化

**官方Source身份缓存根因不适用；保留发送时序回归。** 官方已实施的是Source物理连接identity登记缓存；官方文档P0-2发送前免查询仍待产品决定。TCode dispatchCommand同步捕获已有projectId→建envelope，不先await resolveSessionDirectories；Host亦无Source alias登记链。本地没有此根因，不能说已修性能或绝无延迟。

官网原文：优化远程会话发消息延迟问题。

官方：[packages/ui/src/v4/SessionPane.tsx:2139](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/SessionPane.tsx#L2139)；[packages/desktop/src/host/index.ts:2220](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/host/index.ts#L2220)；[docs/issues/remote-performance-3-16/01-remote-session-lag-analysis.md:18](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/issues/remote-performance-3-16/01-remote-session-lag-analysis.md#L18)；[packages/services/src/project/index.ts:420 export function createRemoteIdentityRegistrationCache](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/project/index.ts#L420)；[packages/desktop/src/host/index.ts:2223 const registryProjectIdentityRegistrations =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/host/index.ts#L2223)。

本地：`packages/ui/src/v4/SessionPane.tsx:1`；`packages/services/src/project/index.ts:206`；`packages/ui/src/v4/SessionPane.tsx:1405`（const dispatchCommand = useCallback）。

采用与适配：不引入Source Server/alias表只为套缓存；保留现有发送冻结/CommandInbox。远程回归记录回车到pending/ACK，只纳入本地被真实证实的额外等待。

定制关系/纠正：旧稿排除单根因证据已补完整：官方已实现为物理Source连接身份登记缓存，本地无该调用链。此前“继续核对”已完成为静态范围结论。

验收：发前不新增远端resolve RTT；同条件远端操作记录pending和ACK时序；此项不是性能提升承诺。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。只排除官方已证根因，未做TCode远端性能基准。

### 3.16.3：远程目录失败保留本地项目

**已有等价覆盖，纳入回归。** 本地已有每source快照，catch只更新当前source.key，不能清其他本地/在线Host树；属于静态已覆盖而非真实断连UI通过。

官网原文：远程目录读取失败时，本地项目列表保持可见。

官方：[packages/ui/src/project-sidebar/useProjectTree.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/useProjectTree.ts#L1)；[packages/ui/src/project-sidebar/useProjectTree.ts:34 export](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/useProjectTree.ts#L34)。

本地：`packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx:153`；`packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx:133`（setSnapshots((current) =>）；`packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx:83`（snapshot.source.key === source.key）。

采用与适配：保留TCode当前ProjectDirectoryProvider，不整体替换官方统一树。与远端修复包复用一个失败隔离交互验收。

定制关系/纠正：本地错误只更新相同source.key，保留其他Host快照；需失败路径回归，不能仅凭UI结构称已运行通过。

验收：一个远端readTree失败保留本地及另一在线Host、失败项显示真实错误可重试；迟到旧source不覆盖新连接。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态隔离逻辑核实，未运行真实远端断连UI。

### 3.16.3：手机远控终端修复

**同步通用终端修复。** 本地persistentKey复用只迁移DOM，write/onData/dispose仍捕获旧terminalService；服务代理换代后不能重绑，现有SidePaneTerminalPane可达。

官网原文：修复手机远控终端问题。

官方：[packages/web/src/web-remote-control/app/webRemoteControlLifecycle.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/web/src/web-remote-control/app/webRemoteControlLifecycle.ts#L1)；[packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts:21](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts#L21)；[packages/ui/src/terminal/TerminalSession.tsx:343](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/TerminalSession.tsx#L343)；[packages/ui/src/terminal/TerminalSession.tsx:362](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/TerminalSession.tsx#L362)；[packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts:23](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts#L23)。

本地：`packages/ui/src/terminal/TerminalSession.tsx:339`；`packages/ui/src/terminal/TerminalSession.tsx:644`。

有界检索范围（目录，无源码行锚点）：`packages/web/src` 目录定向枚举无web-remote-control模块；`packages/desktop/src/main` 无官方web-remote-relay模块。

采用与适配：采用官方createSidePaneTerminalConnection、rebind、迟到回调代际校验、registry的workspace/clientNamespace/terminalOwnerId验证与清理，保留本地workspaceIdentity与终端保活。PC范围不新增手机输入专项或外部relay。

定制关系/纠正：旧稿以官方手机产品未采用整项排除，漏掉现有通用终端缺陷。最终官方rebind在TerminalSession.tsx:362，不能沿用中间版本340行。

验收：同persistentKey同owner服务换代后输入/输出/关闭使用新服务；旧服务迟到事件丢弃；同路径不同Host不复用；旧owner释放；正常工作区切换保留scrollback和profile theme；关闭实际终止PTY。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。公开说明未给细分故障，不能把全部手机终端改动装成确切单一修复；消费者不在当前产品。

### 3.16.3：仅远程项目时测试模型

**同步。** 本地connectivityWorkspacePath为空且remote-active时直接返回本地工作区不可用；官方由本机Host创建对话目录

官网原文：修复只打开远程项目时无法测试模型的问题。

官方：[packages/ui/src/hooks/useModelProviders.ts:190](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/hooks/useModelProviders.ts#L190)。

本地：`packages/ui/src/hooks/useModelProviders.ts:211`；`packages/ui/src/lib/modelProviderConnectivityTarget.ts:45`。

采用与适配：取官方fileService回退及依赖；已有connectivityTarget helper保留（本地已有更严remote识别），不把远端路径交本机、不新增隐藏项目。

定制关系/纠正：本地只有远端tab时确有早退错误。采用官方本机Host会话目录fallback，不传远端cwd到本机，不增加隐藏项目。

验收：只开SSH/WSL远程tab仍能测试本机全局模型；Host目录创建失败显示明确原因；不创建远端路径或改变活动任务。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态可达失败分支；未请求真实模型。

### 3.16.3：文件树位于预览左侧

**同步。** 本地FILE_MANAGER_PANEL_IDS为preview,directory且preview先渲染；官方恢复directory,preview

官网原文：文件树恢复显示在预览区左侧。

官方：[packages/ui/src/WorkspaceFileTree.tsx:22](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WorkspaceFileTree.tsx#L22)。

本地：`packages/ui/src/WorkspaceFileTree.tsx:22`；`packages/ui/src/WorkspaceFileTree.tsx:141`。

采用与适配：仅取官方面板顺序/图标/相关布局状态hunk；保留TCode跨workspace文件入口归属、现有preview回调和resize持久化。

定制关系/纠正：旧稿建议改同步。同时调整面板ID顺序和默认/恢复尺寸，保留本地跨工作区预览归属。

验收：PC宽高变化时树左预览右、可折叠拖动；跨目录预览不切换任务或污染面板归属。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态布局确认；未看实际界面。

### 3.16.3：侧栏优先已安装插件

**同步官方推荐启动区与installed优先。** 当前仅显示已安装启用surface，已安装优先在原集合天然满足；完整本轮同步还需采用官方推荐/安装/启用/打开入口，不能因旧产品少一个入口排除。

官网原文：侧栏插件列表优先显示已安装的插件。

官方：[packages/ui/src/plugin-ui/adapters/useRecommendedUiPlugins.ts:81](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/useRecommendedUiPlugins.ts#L81)。

本地：`packages/ui/src/plugin-ui/components/PluginUiLauncherItems.tsx:32`；`packages/ui/src/plugin-ui/adapters/usePluginUiSurfaces.ts:36`；`apps/tcode-cli/packages/bootstrap/src/tcode-protocol/plugin-ui-surfaces.ts:18`。

采用与适配：采用useUiPluginRecommendations、useRecommendedUiPlugins和Launcher条目；Hub客户端配置新增可选uiPluginRecommendations[{pluginId,surfaceId}]，来源仍Hub/内置目录，按真实安装状态和listSurfaces校验。已安装（含暂停）优先且组内稳定排序，安装/启用成功只刷新，不自动打开；保留通用任务/pane/identity失效与内部node-repl-host隐藏。

定制关系/纠正：旧稿只说明本地集合排序天然满足，但不应以能力尚缺排除完整推荐启动区；本轮明确纳入Hub适配。

验收：Hub推荐能显示可安装/启用/打开状态；已安装含暂停优先；无推荐保持原已安装可用入口；市场/配置失联不伪造安装成功；Scope变更旧操作不打开新会话；不请求官方CDN或遥测。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态调用链反证；覆盖的仅当前launcher。

### 3.16.3：插件市场返回与界面修复

**同步适用界面修复，返回保留等价入口。** 官方添加详情/管理返回按钮和局部视觉调整；TCode已把返回放到Settings顶栏面包屑，商店/管理布局深度定制

官网原文：插件市场修复多处界面问题，返回操作更清晰。

官方：[packages/ui/src/settings/PluginStorePage.tsx:555](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PluginStorePage.tsx#L555)；[packages/ui/src/settings/PluginStorePage.tsx:659](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PluginStorePage.tsx#L659)；[packages/ui/src/settings/PluginStoreListView.tsx:189](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PluginStoreListView.tsx#L189)；[packages/ui/src/settings/PluginStoreListView.tsx:308](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PluginStoreListView.tsx#L308)。

本地：`packages/ui/src/settings/PluginStorePage.tsx:374`；`packages/ui/src/settings/PluginsSection.tsx:1157`；`packages/ui/src/settings/SettingsHeaderBreadcrumb.tsx:92`；`packages/ui/src/settings/PluginStoreListView.tsx:335`。

采用与适配：返回语义由本地唯一顶栏面包屑承担，核对store/detail/manage的滚动恢复和scope失效；采用官方StoreSection的px-2/font-medium等适用微调。管理入口本地已是齿轮，不照搬官方整行大按钮。

定制关系/纠正：旧稿“样式变化不自动移植”不符合本轮完整适用同步。已确认本地PluginStoreListView.tsx:335–336仍pb-2/font-semibold，而官方308–309已px-2/font-medium。

验收：市场→详情→返回恢复滚动；市场→管理→详情→市场；目标远端关闭后返回不会跳错误工作区。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未实际操作UI；无法由笼统条目证明未列子项全部等价。

### 3.16.3：更新说明气泡可悬停

**已有等价根机制，显式固定官方hover契约并验收。** 官方TooltipHoverDelayContext会使严格延迟作用域内Root再包disableHoverableContent=true且Content禁用pointerEvents；alwaysDelay=false用于清此新上下文。本地组件只是直接Radix Provider，且气泡已有独立Provider，不存在该根因。

官网原文：更新说明气泡支持悬停，方便查看完整内容。

官方：[packages/ui/src/UpdateReleaseNotesTooltip.tsx:27](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/UpdateReleaseNotesTooltip.tsx#L27)；[packages/ui/src/components/ui/tooltip.tsx:9](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/components/ui/tooltip.tsx#L9)。

本地：`packages/ui/src/UpdateReleaseNotesTooltip.tsx:27`；`packages/ui/src/components/ui/tooltip.tsx:9`。

采用与适配：保留本地独立Radix provider，在更新说明provider显式声明disableHoverableContent=false以固定可悬停契约；本地没有alwaysDelay上下文，不引入无用途的整个tooltip实现。验证可移入、滚动和点击链接。

定制关系/纠正：本地独立provider已不继承官方严格延迟根因，但未经操作不能称悬停完全验收。官方可独立采用的false声明适用，本轮纳入，避免以“无新tooltip根因”跳过官方行为。

验收：实际鼠标移入气泡阅读、滚动、点链接与移出关闭；验证既有sticky滚动scope无退化。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本地源码排除了官方新增继承根因；未做实际hover。已查Radix官方源码Provider默认disableHoverableContent=false，但该在线main不是本地锁定1.2.8的安装态证据。

### 3.16.3：打开文件夹识别为项目

**同步原子复用并保留本地共享目录语义。** TCode上次同步已readProjects匹配root，0命中创建、1命中复用、多命中保留未归类；不能再称本地打开目录不建项目。官方repository原子reuse可避免两窗口同时0命中重复创建

官网原文：打开本地文件夹时会被正确识别为项目。

官方：[packages/services/src/project-storage/project-repository.ts:246](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/project-storage/project-repository.ts#L246)；[packages/ui/src/root/useRootWorkspaceActions.ts:603](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/root/useRootWorkspaceActions.ts#L603)。

本地：`packages/ui/src/root/useRootWorkspaceActions.ts:448`；`packages/services/src/project-storage/repository.ts:197`；`packages/ui/src/root/useRootWorkspaceActions.ts:452`。

采用与适配：本地已有0命中创建/1命中复用/多命中未归类，保留这些契约；采用官方reuseExistingRoot在仓库单事务查建，适配多root/同root多项目歧义，不取官方首匹配擅选。冷启动传入`--open-workspace`（或deep link）的目录与跨窗口激活原先只开tab不查建项目，现与其他目录入口共用`handleSelectProject`接纳，规则见`packages/services/src/project/project.spec.md`。

定制关系/纠正：旧稿把原子性降为可选。两窗口同时0命中后分别创建是已识别竞争窗口，应本轮纳入官方原子查建，不能只用单窗口路径称完全覆盖。

验收：重复打开已有单项目不新增；新目录建项目；共享root多个项目仍不擅选；两窗口并发打开新目录最多一个自动项目。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。已确认正常等价；并发缺口是基于读写顺序的静态分析，未做多窗口复现。

### 3.16.3：重启恢复会话保留附加目录

**已有等价覆盖，纳入回归。** TCode持久execution_directories并在恢复会话中取回；无需整体替换官方项目仓库

官网原文：重启后恢复会话时子目录不再丢失。

官方：[packages/services/src/project-storage/project-repository.ts:90](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/project-storage/project-repository.ts#L90)。

本地：`packages/services/src/project-storage/repository.ts:338`；`packages/services/src/node.ts:1939`；`packages/services/src/tcode-agent/tcodeAgentService.ts:3486`。

采用与适配：保持TCode执行目录快照不可随项目编辑漂移；与并发持久化修复共同回归，避免误将行覆盖问题归为目录解析缺失。

定制关系/纠正：本地已有执行目录快照和恢复接线；核对恢复输入，不整体替换官方project repository。

验收：带两个附加目录任务重启恢复一致，后来编辑项目roots不改变旧任务cwd快照。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态链路确认，未做重启实测。

### 3.16.3：多会话并发写入异常

**同步。** 本地共享DatabaseSync事务期间await messages/input repo会让其他会话写入混入同事务，失败时误回滚；本地updateSession还保留全行旧快照覆盖，官方PATCH在3.16.2已存在

官网原文：修复多个会话同时写入时数据可能异常的问题。

官方：[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/messages.ts:41](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/messages.ts#L41)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/session-inputs.ts:200](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/session-inputs.ts#L200)；[apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts:379](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts#L379)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:76](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts#L76)；[apps/zcode-cli/packages/adapters/tests/session-store-transaction-writers.test.ts:209](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/tests/session-store-transaction-writers.test.ts#L209)。

本地：`apps/tcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts:441`；`apps/tcode-cli/packages/adapters/src/storage/session-store/repositories/session-inputs.ts:201`；`apps/tcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:80`；`apps/tcode-cli/packages/bootstrap/src/app/session-store.ts:88`；`apps/tcode-cli/packages/bootstrap/src/tcode-protocol-entrypoint.ts:127`。

采用与适配：移植官方同步repo和fork/shared-import/promote事务内去await小块；SessionStorePort外层Promise接口保留。另补3.16.2 PATCH列更新遗漏，保留TCode time_archived/includeArchived、time_updated不回退和Hub用量监听。不得一并引入purgeSessions/项目删除/commitMessageBundle等非必要新增能力或整体替换storage/index导出。

定制关系/纠正：事务中await让出导致跨会话写混入回滚、updateSession旧快照全行覆盖是两个真实风险，后者官方3.16.2已存在而本地遗漏。采用官方同步repo和PATCH列更新，同时保留time_archived/includeArchived、time_updated单调与Hub用量回调。项目清理所需purge接口属于本轮另一能力依赖，不能再一概排除。

验收：两个会话并发写：故意A事务中部失败，B成功写仍存在；fork/import/promote各覆盖成功/失败；标题与权限并发都保留；归档列不丢；重启读取一致。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。实际函数+内存SQLite探针已证明TCode并发title被覆盖、官方保留；事务误回滚本阶段为静态与官方回归代码证据，未执行完整adapter集成。

### 3.16.3：容器官方插件缓存更新

**同步。** 本地replaceSeedRoot只处理ENOENT，overlayfs下层目录rename的EXDEV将致命上抛；官方在seed lock内去marker后删除旧target再promote

官网原文：修复容器环境下官方插件缓存无法更新的问题。

官方：[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:549](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L549)；[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:202](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L202)；[apps/zcode-cli/packages/bootstrap/tests/bundled-plugins-resilience.test.ts:531](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/tests/bundled-plugins-resilience.test.ts#L531)。

本地：`apps/tcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:515`；`apps/tcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:188`。

采用与适配：直接移植官方EXDEV判定/marker优先删除/seed锁内替换/降级分支；保留本地官方市场、seed输入和suppression。此处代码内缓存删除是特定恢复机制，实施验收只碰隔离缓存。

定制关系/纠正：确认容器overlay旧target rename可返回EXDEV，采用官方精确恢复；不盲目把EXDEV纳入重试，不把缓存清理扩成用户目录删除。

验收：Linux容器overlay下层target更新成功；删除中断marker已移除，下次可重seed；promote失败只回退有效缓存、不伪造成功；Windows正常rename路径保持。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。静态同缺陷条件成立；未运行Linux容器/overlayfs。

### 3.17.2：Sites官方插件与网站一键部署

**同步可复用插件与Hub适配计划，外部部署依赖待产品确认。** 本地缺插件和Hub Sites API；官方0.4.2真实范围含静态+Node24+Python3.12，需完整内网架构适配而非接空服务。

官网原文：新增 ZCode Sites 官方插件，支持一键部署网站

官方：[apps/zcode-cli/packages/zcode-site-plugin/src/server/api.ts:8](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/zcode-site-plugin/src/server/api.ts#L8)；[apps/zcode-cli/packages/zcode-site-plugin/src/server/main.ts:27](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/zcode-site-plugin/src/server/main.ts#L27)；[apps/zcode-cli/packages/zcode-site-plugin/scripts/zcode-site.mjs:246](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/zcode-site-plugin/scripts/zcode-site.mjs#L246)。

本地：`CONTEXT.md:7`；`AGENTS.md:1`。

采用与适配：采用官方Sites0.4.2静态站、Node24和Python3.12完整真实前端/技能/路由/部署打包契约，作为内网Sites完整架构提案：Hub唯一拥有部署元数据和日志，通过受限Docker执行；离线运行依赖必须在包内，禁止npm/pip联网补包，默认拒外网。保留90秒GET /健康契约、0.0.0.0:3000和512MB临时DATA_DIR，替换官方消息身份认证，不直接恢复OAuth。静态仅是完整能力子集，不能声称静态就等效。整体计划待用户审核后实施。

定制关系/纠正：旧稿直接excluded不符合用户全面适用同步；官方云端账号/套餐/服务不可直接恢复，但可复用部分与Hub适配应纳入计划，具体托管范围/成本须由主计划明确。

验收：静态、Node24、Python3.12各完成真实内网发布；90秒GET /健康判定与失败日志；重启/回退/并发和部署鉴权；离线包依赖完整且默认拒外网；静态访问与动态数据生命周期符合契约

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：插件管理一键全部更新

**同步。** 建议可选移植官方串行算法、按钮和真实boolean结果

官网原文：插件管理支持一键全部更新

官方：[packages/ui/src/settings/pluginStoreListing.ts:110](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/pluginStoreListing.ts#L110)；[packages/ui/src/settings/PluginStoreCard.tsx:265](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PluginStoreCard.tsx#L265)；[packages/ui/src/settings/PluginsSection.tsx:417](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PluginsSection.tsx#L417)；[packages/ui/src/store/pluginManagementStore.ts:93](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/store/pluginManagementStore.ts#L93)。

本地：`packages/ui/src/settings/PluginsSection.tsx:377`；`packages/ui/src/store/pluginManagementStore.ts:79`；`packages/ui/src/store/pluginManagementStore.ts:292`。

采用与适配：先返回官方boolean结果，再移植updatePluginsSerially；用现有store Scope/identity与operationId适配guard，不新增已接纳更新状态所有者，不开启CDN。

定制关系/纠正：旧稿optional改同步。采用updatePluginsSerially和scope/current guard；本地operationId唯一owner可以适配，不能复制不存在的activeOperations。上下文变更及时停止，保留Hub/个人来源与孤立插件合同。

验收：一项失败继续后续；Scope切换中止；行内更新不重复；Hub断连不伪报成功；内部插件/孤立来源保持既有边界

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：Kimi K3.1 Pro、MiniMax M3.1 Flash等模型配置

**同步所有适用模型与供应商规则。** 建议选择性同步模型事实及第三方模板

官网原文：新增 Kimi K3.1 Pro、MiniMax M3.1 Flash 等模型配置项

官方：[config/provider/zcode-builtin.json:3](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/config/provider/zcode-builtin.json#L3)。

本地：`config/provider/tcode-builtin.json:3`；`packages/provider-node/src/tcode-builtin-provider-config-source.ts:92`；`packages/provider/src/resolver.ts:225`。

采用与适配：移植3c5→a9完整适用template/model rule/能力/别名增删，包括Kimi Code国内国际、MiniMax M Plan、Qwen Coding/Token Team、Tencent TokenHub、Volcengine、Stepfun、SiliconFlow、OpenCode Go及OpenAI/Anthropic/xAI/OpenRouter规则。沿本地schema、revision单调和Hub覆盖；排除仅官方账号/套餐身份路径，不按highspeed字符串误删第三方API模型。确认用户已选退役型号仍保持可识别历史或错误，不悄悄更换模型。

定制关系/纠正：旧稿“选择性”不得缩成只补两个显示名称；官网“等”有完整配置delta。模板只供显式用户配置，不能自动探测/外联。

验收：模型/别名/能力规则完整；旧配置和Hub托管不覆盖；未配置Key无请求；不恢复官方账号模板

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。没有真实新模型连通性验证

### 3.17.2：文档查看按会话隔离与文档插件共用进程

**同步（与3.16.3文档三条合并）。** 本地尚未引入，官方可离线真实采用；计划采用工作区进程复用和根会话状态隔离。

官网原文：文档查看器按会话隔离，多个文档插件共用进程降低占用

官方：[apps/zcode-cli/packages/office-runtime/src/adapters/server.ts:101](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/office-runtime/src/adapters/server.ts#L101)。

本地：`apps/tcode-cli/packages/document-skills-plugin/.tcode-plugin/plugin.json:1`。

采用与适配：见3.16.3“文档查看状态”“办公进程复用”“子代理已开文档”成组计划，避免重复实施。

定制关系/纠正：旧稿“不适用”改同步，不因本地尚缺新体系而排除。

验收：与3.16.3文档会话隔离、共享进程、子代理根会话成组验收，成本不重复

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：图片预览标注并追加为附件

**同步。** 建议可选移植官方编辑器与附件hook

官网原文：图片预览支持标注编辑并作为附件发送

官方：[packages/ui/src/image-preview-editor/composerTarget.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/image-preview-editor/composerTarget.ts#L1)；[packages/ui/src/image-preview-editor/ImagePreviewSurface.tsx:302](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/image-preview-editor/ImagePreviewSurface.tsx#L302)；[packages/ui/src/v4/composer/useComposerAttachments.ts:711](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/composer/useComposerAttachments.ts#L711)；[packages/ui/src/components/ai-elements/image-preview-dialog.tsx:422](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/components/ai-elements/image-preview-dialog.tsx#L422)。

本地：`packages/ui/src/components/ai-elements/image-preview-dialog.tsx:1`；`packages/ui/src/previewPaneImageContent.spec.md:5`。

采用与适配：新增官方editor目录、共享弹窗与附件hook注册；异步导出前捕获接收方；不整替Composer，不擅自更改侧栏图片预览。

定制关系/纠正：旧稿optional改同步；新增官方editor模块、共享弹窗与附件target注册，保留TCode侧栏图片缩放/拖拽/菜单，不假定官方标注覆盖所有图片入口。

验收：标注导出附件不自动发送；导出中切会话不得串写；关闭Composer后拒绝追加；原图与复制下载缩放不退化

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：未读任务筛选

**同步。** 建议可选移植只读选择器与现有侧栏视图

官网原文：新增未读任务筛选

官方：[packages/ui/src/project-sidebar/view.ts:124](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/view.ts#L124)；[packages/ui/src/project-sidebar/ProjectSidebarListHeader.tsx:99](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/ProjectSidebarListHeader.tsx#L99)；[packages/ui/src/project-sidebar/view-preference.ts:3](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/view-preference.ts#L3)；[packages/ui/src/project-sidebar/view.ts:133](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/view.ts#L133)。

本地：`packages/ui/src/lib/sidebarTaskPreferences.ts:4`；`packages/ui/src/WorkspaceSidebar.tsx:174`；`packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx:337`；`packages/ui/src/project-sidebar/view.ts:38`。

采用与适配：增加unread视图与持久化校验，采用官方selectUnreadProjectRows的非归档、未读、可见项目/置顶/本地无项目过滤、identity去重及排序；在TCode多source结构中适配真实可见性，复用既有未读与任务栏事实，不新增第二套未读写入。

定制关系/纠正：旧稿摘要漏掉软删项目孤儿过滤、置顶与本地未归类例外，且optional改同步。本地远端attachment未归类语义与官方source-server不同，不可直接以hostId===local抹掉现有可见任务。

验收：去重；归档排除；清除后退出筛选；离线只读投影保留；任务栏同源

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：设置批量管理项目并可清理数据

**同步。** 独立可选大功能，不作为删除后新任务修复的依赖

官网原文：设置页可批量管理项目，删除时可同时清理数据

官方：[packages/ui/src/project-sidebar/useProjectManagement.ts:137](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/useProjectManagement.ts#L137)；[packages/ui/src/project-sidebar/ProjectManagement.tsx:46](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/ProjectManagement.tsx#L46)；[packages/ui/src/project-sidebar/project-management-view.ts:39](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/project-management-view.ts#L39)；[packages/services/src/project/data/project-data.ts:56](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/project/data/project-data.ts#L56)。

本地：`packages/services/src/project/project.spec.md:5`；`packages/services/src/project-storage/repository.ts:279`。

采用与适配：移植官方批量管理UI/选择器/真实进度及失败统计、软删/恢复、测量/永久清理接口；复用本地TaskIndexRepo所有权，补CLI session数据与目录记忆/检查点安全purge。采用官方共享引用、运行中跳过、删除前算目录、CLI成功后删Host行、目录失败保留可重试行等机制；不删用户源目录，不越权清远端。

定制关系/纠正：旧稿“先只修新任务不引入批量”不符合本轮范围；批量和数据清理纳入，但删除已删项目继承bug仍可独立先做。

验收：软删可恢复；永久清理明确确认；跨Host/多root不误删；引用/运行中跳过；部分失败与重试；不删源码目录

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：设置页统一远程数据同步功能

**存在问题。** 官方把技能、MCP、插件、子智能体、命令、Hook、模型配置等在统一比较/选择/导入界面编排；本地仍有技能/MCP/插件三个独立同步流程，未接新版 Source Server / settings-scope。能力缺口成立，但不是应整包导入 Source Server 的理由。

官网原文：设置页统一远程数据同步功能

官方：[packages/ui/src/data-sync/ui/DataSyncSection.tsx:28 export interface DataSyncSectionProps {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/data-sync/ui/DataSyncSection.tsx#L28)；[packages/services/src/data-sync/userConfigSyncService.ts:15 export function createUserConfigSyncService(): IUserConfigSyncService {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/data-sync/userConfigSyncService.ts#L15)；[packages/shared/src/remote-sync.ts:3 export interface RemoteSyncWriteAccessResult {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/shared/src/remote-sync.ts#L3)。

本地：`packages/ui/src/settings/RemoteSyncActions.tsx:215`（export function RemoteSyncDialogs）；`packages/services/src/skill-sync/skillSyncService.ts:29`（export function createSkillSyncService(options?: { maxArchiveBytes?: number }): ISkillSyncService {）。

采用与适配：采用官方data-sync/domain、app、UI及六类用户配置实现：技能、插件、MCP、子智能体、命令、Hook支持双向比较、选择、冲突检查、显式导入及结果。模型配置区按固定a9真实合同只读Personal视图和已有Main provisioning状态/重试，不进入勾选或推送全部；模型写入和凭据仍由原Host链唯一持有，不新增任意双向模型或Renderer密钥路由。目标发现接现有window Host与远端注册表，保留workspaceIdentity稳定键、remoteSessionId路由、Hub与用户覆盖优先级；OAuth不迁移。六类同形操作通过一个严格category的user-config-sync五方法通道分派，复用原文件/配置owner，不向三个旧同步服务各叠加方法。

定制关系/纠正：不再建议另批或裁为三个旧入口；不引入Source Server架构。

验收：源/目标按完整 identity 隔离，同路径不同 SSH/WSL authority 不混用。；本机→远端及反向比较，冲突/跳过/失败分别显示；断连后不得写到本机。；模型区只读Personal配置及既有Main provisioning状态/重试，不勾选/推送；凭据不进入Renderer，OAuth不迁移，Hub与用户覆盖优先级保持。Hub插件使用现有安装入口。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。不再建议另批或裁为三个旧入口；不引入Source Server架构。

### 3.17.2：远程设备改为紧凑的可搜索列表

**存在问题。** 官方Source Server管理页在本地无对应，但紧凑展示/搜索/稳定排序是可适配通用能力。TCode已有SSH历史建议和SSH/WSL/Docker连接元数据，不应因面板类名不同排除。

官网原文：远程设备改为紧凑的可搜索列表

官方：[packages/ui/src/settings/SourceServerManagementPanel.tsx:69 matchesSourceServerDeviceSearch](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/SourceServerManagementPanel.tsx#L69)；[packages/ui/src/settings/sourceServerDeviceList.ts:2 export interface SourceServerDeviceRecency {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/sourceServerDeviceList.ts#L2)。

本地：`packages/ui/src/settings/settingsPageConfig.ts:59`（BASE_SETTINGS_SECTIONS）；`packages/ui/src/RemoteConnectionFields.tsx:144`（const sshHistorySuggestions =）；`packages/ui/src/lib/remoteWorkspaceHistory.ts:139`（export function buildRemoteWorkspaceIdentity）。

采用与适配：完整采用官方matchesSourceServerDeviceSearch、最近使用稳定排序/冻结排序及紧凑列表交互，接入本地现有连接管理入口。事实来自当前连接/remoteWorkspaceHistory，按Host与workspaceIdentity隔离，不建立SourceServer记录、云设备或第二套Host。

定制关系/纠正：纳入整体同步；展示语义适配本地现有连接入口，官方常驻设备资产不引入。

验收：SSH主机/用户名/端口/别名、WSL发行版、Docker容器名称搜索不区分大小写，空查询显示全部；在线/最近排序稳定，状态变化不跳位。；同路径不同Host不混用；过滤后连接仍是原target，离线记录不伪装在线；中文PC不同窗口宽高可用。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。纳入整体同步；展示语义适配本地现有连接入口，官方常驻设备资产不引入。

### 3.17.2：远程设备菜单支持停止、重启远端服务

**不适用。** 官方菜单调用Source Server持久服务生命周期。本地IRemoteBackend仅detect/upload/exec/exists/readFile/dispose；window registry管理逻辑attachment与物理连接，SSH dispose仅client.end，WSL只关自有child且明确不得terminate distro；无等效系统服务stop/restart契约。

官网原文：远程设备菜单支持停止、重启远端服务

官方：[packages/ui/src/settings/SourceServerManagementPanel.tsx:92 resolveSourceServerLifecycleActionAvailability](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/SourceServerManagementPanel.tsx#L92)。

本地：`packages/ui/src/settings/settingsPageConfig.ts:59`（BASE_SETTINGS_SECTIONS）；`packages/desktop/src/host/windowRemoteConnectionRegistry.ts:17`（export interface WindowRemoteConnectionCloseEvent {）；`packages/server/src/remote/backend.ts:32`（export interface IRemoteBackend）；`packages/desktop/src/host/windowRemoteConnectionRegistry.ts:360`（entry.disposePromise = Promise.resolve(entry.handle?.dispose())）；`packages/server/src/remote/ssh-backend.ts:598`（dispose(): void）；`packages/server/src/remote/wsl-backend.ts:435`（绝不 terminate distro）。

采用与适配：不移植官方常驻服务停止/重启动作。保持当前连接断开/重连和自有runtime释放，不把disconnect更名停止服务，不引入SourceServer/RemoteHost。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：断开一个attachment不得结束其他workspace/running任务；WSL只关闭backend拥有child，不terminate distro；现有重连保持。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：工作流因配额暂停后，配额重置时自动继续运行

**存在问题。** 本地已经有 stopped(provider)/providerStop.kind=quota/resetAt 及手动 resume，缺到期调度与冷启动补做。官方基于 run journal 复核后在 resetAt+60秒恢复，不修改run事实的所有者；最多补做2次瞬态拒绝，同一重置时间不循环。

官网原文：工作流因配额暂停后，配额重置时自动继续运行

官方：[apps/zcode-cli/packages/bootstrap/src/app/dynamic-workflow-quota-resume.ts:87 export function quotaResumeAt](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/dynamic-workflow-quota-resume.ts#L87)；[apps/zcode-cli/packages/bootstrap/src/app/create-app.ts:100 startWorkflowQuotaAutoResume](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/create-app.ts#L100)。

本地：`apps/tcode-cli/packages/bootstrap/src/app/dynamic-workflow-run-service.ts:447`（async resume(）；`apps/tcode-cli/packages/adapters/src/model/workflow-model-failure-policy.ts:134`（resetAt）。

采用与适配：优先原文件、create-app 装配和 run-settled 订阅/释放 hunk；保留现有 execution boundary/owner/lease。仅对当前已支持的 quota stop 形态生效，无 resetAt 不猜测，用户停止/修订优先。不恢复官方套餐或闲时任务。

定制关系/纠正：纳入通用quota/resetAt恢复；本地已支持该停止形态，不因无官方套餐排除。

验收：提前/到期、冷启动到期、用户手动恢复/停止、superseded、同resetAt拒绝不循环。；会话关闭取消计时器；重启从journal重建；恢复后终态通知和后台任务追踪正确。；官方bootstrap/tests/dynamic-workflow-quota-resume.test.ts已核实存在，适配至本地隔离QA执行；create-app关联装配按实际调用链测试。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。纳入通用quota/resetAt恢复；本地已支持该停止形态，不因无官方套餐排除。

### 3.17.2：Computer Use 新增多会话光标

**同步官方实物能力，原生功能仍需真实运行验收。** 公开placeholder不能证明native；有效签名Windows3.17.2实物已含新helper/native及多会话光标API，来源不再阻塞。

官网原文：Computer Use 新增多会话光标

官方：[docs/cua/producer/multi-session-cursor-overlay-spec.md:83 ## 4.](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/cua/producer/multi-session-cursor-overlay-spec.md#L83)；[packages/zcode-cua/package.json:5 API-compatible placeholder](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/zcode-cua/package.json#L5)；[packages/zcode-cua/index.js:1 UNAVAILABLE_TEXT](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/zcode-cua/index.js#L1)。

本地：`apps/tcode-cli/dependencies/computer-use/manifest.json:6`（componentVersion）；`apps/tcode-cli/packages/node-repl-host/src/cua-bridge.ts:116`（session_id）；`apps/tcode-cli/packages/node-repl-host/src/cua-broker.ts:125`（context.sessionId）。

采用与适配：采用官方新实物输入+三处本地修复，配套Electron44与session/窗口/光标生命周期；native不改，独立0.6.6候选，旧0.6.5原字节保留。

定制关系/纠正：本报告只核实公开源码边界；原生实物证据与完整成本由插件域正式audit负责，不再列缺输入阻塞。

验收：真实native加载与三修复；多会话光标独立结束/取消/换窗；authority与stale防护；升级DLL释放/旧会话恢复；默认禁用与零外联

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本报告只核实公开源码边界；原生实物证据与完整成本由插件域正式audit负责，不再列缺输入阻塞。

#### 官方文档与Windows产物差异

官方固定a9的`docs/cua/producer/multi-session-cursor-overlay-spec.md:45`称Windows生命周期链端到端可用；实际a9 `services/node.ts:1910`仍为darwin PiP gate，公开pip client为stub，签名3.17.2 helper还受runtimeReady/--pip-mode限制。Terra第三轮实测发现Windows终态未接，故多会话光标条目不能仅据该文档记为已实现等效。

本地必要适配复用现有helper私有父子IPC，原native字节不改。物理Runtime退役使用`runtime-retired`隐藏本会话光标，可由新incarnation恢复；永久`session-closed`才写关闭墓碑并移除。Node只同步取得已有helper，不为清理启动新helper，也不因插件刚禁用跳过旧资源清理。受控fork与实际PC分开；候选5已在a5fdc969状态矩阵及78a7a523两张原始PNG中验证A隐藏/B保留、取消与自然退出，四自有PID均退出0；这些是自有fixture上的真实Windows证据，仍不冒称最终Desktop安装升级验收。精确路径与日志由sources的`shippedEvidence.cua.localWindowsLifecycleAdaptation`和插件证据给出。

### 3.17.2：未安装 Node 的电脑上 MCP 服务器也能正常启动

**存在问题。** Agent本身可用Electron内置Node启动，但其stdio MCP配置里的node/npm/npx仍由系统PATH解析；本地createTransport没有fallback provider/env注入。因此无Node机器会在现有MCP能力上启动失败，不能用Agent能启动证明MCP能启动。

官网原文：未安装 Node 的电脑上 MCP 服务器也能正常启动

官方：[apps/zcode-cli/packages/adapters/src/mcp/node-fallback.ts:199 createMcpNodeFallbackProvider](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/node-fallback.ts#L199)；[apps/zcode-cli/packages/bootstrap/src/app/mcp-node-fallback.ts:28 resolveMcpNodeFallbackProvider](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/mcp-node-fallback.ts#L28)；[packages/desktop/scripts/bundled-npm-assets.mjs:20 BUNDLED_NPM_STAGED_SEGMENTS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/scripts/bundled-npm-assets.mjs#L20)。

本地：`apps/tcode-cli/packages/adapters/src/mcp/index.ts:1912`（private async createTransport）；`packages/services/src/tcode-agent/tcodeAgentProcessManager.ts:381`（ELECTRON_RUN_AS_NODE）。

采用与适配：按官方node-fallback、bootstrap解析、adapter env注入和desktop随包npm staging最小完整移植。shim放PATH末尾，已安装系统Node优先，fallback准备受timeout/cancel约束；固定npm输入纳入source-assets清单，不能运行时自动下载。npx包仍须预装/内网源或用户显式联网配置。

定制关系/纠正：完整纳入，不能将无系统Node误解为离线可自动安装未缓存任意npm包。

验收：隔离PATH移除Node：node/npm/npx分别启动最小无害MCP，带空格/中文路径可用。；有Node时系统优先；取消/准备超时停止；纯Node CLI/远端不改变。；生产包内npm/license固定输入完整，打包产物启动真实MCP并验证零外联。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。完整纳入，不能将无系统Node误解为离线可自动安装未缓存任意npm包。

### 3.17.2：预览卡片主体点击打开

**同步。** 建议可选移植两组件小范围改动

官网原文：预览卡片整卡点击即可直接打开

官方：[packages/ui/src/OpenSplitButton.tsx:81](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/OpenSplitButton.tsx#L81)；[packages/ui/src/AssistantPreviewCards.tsx:296](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/AssistantPreviewCards.tsx#L296)。

本地：`packages/ui/src/OpenSplitButton.tsx:121`；`packages/ui/src/AssistantPreviewCards.tsx:316`。

采用与适配：仅移植renderCard(actions)与主体按钮、阻止冒泡，保留现有PPTX/Office和远端预览；不依赖file-open-apps/另存为。

定制关系/纠正：旧稿optional改同步；采用renderCard API与事件隔离，保留Office/PPTX和远端source身份，卡片/菜单使用同一动作，不新造第二条打开路径。

验收：主体鼠标/Enter打开一次；菜单与右键不重复打开；禁用同步；正确来源与文件类型

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：新增 MCP 配置界面（草稿版）

**官网名称未唯一归因；已证草稿App和MCP设置改进纳入。** 定向检查3c5b→a9的MCP设置文件与settingsPageConfig：McpServerForm并非新增，McpSettingsSection主要变化是作用域/信任/统一同步；a9明确新增的是草稿会话MCP UI App文档及pluginUiPaneSession。没有证据证明官网这句明确指向哪一项。

官网原文：新增 MCP 配置界面（草稿版）

官方：[docs/plugins/draft-mcp-ui-session-spec.md:43 ## 目标与产品约束](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/plugins/draft-mcp-ui-session-spec.md#L43)；[packages/ui/src/settings/McpServerForm.tsx:61 export function McpServerForm({](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/McpServerForm.tsx#L61)。

本地：`packages/ui/src/settings/McpServerForm.tsx:61`（export function McpServerForm({）；`packages/ui/src/plugin-ui/adapters/pluginUiSessionBinding.ts:9`（export function createPluginUiSessionActions(）。

采用与适配：不把已有配置表单或草稿App硬称此条唯一实现。已证草稿MCP App完整接线、retain、授权/首发提升纳入；诊断/信任/作用域配置改进分别采用。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：取得官方更明确说明或对应提交前，不承诺新增配置编辑器。；已有MCP配置表单保持其真实现有功能；草稿会话App按独立验收场景执行。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：文件卡、正文链接、菜单定位Finder或资源管理器文件

**同步。** 建议可选移植官方helper与菜单，无需新IPC或完整系统关联服务

官网原文：文件卡片、正文链接和打开菜单支持「在 Finder/资源管理器中打开」并定位到文件

官方：[packages/ui/src/hooks/useFileContextActions.ts:115](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/hooks/useFileContextActions.ts#L115)；[packages/ui/src/OpenSplitButton.tsx:118](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/OpenSplitButton.tsx#L118)；[packages/ui/src/components/ai-elements/message.tsx:1324](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/components/ai-elements/message.tsx#L1324)。

本地：`packages/ui/src/hooks/useFileContextActions.ts:80`；`packages/desktop/src/main/desktopMainIpcPlatform.ts:403`。

采用与适配：采用revealFileInFileManager复用finder/explorer(pathKind:file)，加卡片/正文/下拉入口，Linux失败回目录；保留WSL和远端隐藏边界。

定制关系/纠正：旧稿optional改同步；采用官方revealFileInFileManager及所有官网列明入口，文件定位与目录打开分开，本机/WSL来源可达，SSH/Docker/Web保留边界。

验收：本机/WSL选中文件一次；目录直接打开；SSH/Docker/Web隐藏；纯网址无定位；中文空格路径

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：配置文件损坏时不再被覆盖，避免数据丢失

**存在问题。** 导入MCP/插件以及技能启停读config.json时，解析失败被转为空对象，随后writeFile整文件写回，丢失命令/钩子/技能等未负责字段。不是setting.json备份隔离路径；本地已有settingService坏配置备份不构成此处修复。

官网原文：配置文件损坏时不再被覆盖，避免数据丢失

官方：[packages/services/src/fs/atomicFileUtils.ts:293 export async function updateJsonObjectFile](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/fs/atomicFileUtils.ts#L293)；[packages/services/src/settings-sync/settingsSyncService.ts:1105 async function addMcpServerToZcodeConfig](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/settings-sync/settingsSyncService.ts#L1105)；[packages/services/src/skills/skillsService.ts:558 async function writeSkillEnabledMap](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/skills/skillsService.ts#L558)。

本地：`packages/services/src/settings-sync/settingsSyncService.ts:988`（async function readJsonFileOrEmpty）；`packages/services/src/settings-sync/settingsSyncService.ts:1107`（async function addMcpServerTotcodeConfig）；`packages/services/src/settings-sync/settingsSyncService.ts:1138`（async function addPluginDirToConfig）；`packages/services/src/skills/skillsService.ts:563`（async function writeSkillEnabledMap）。

采用与适配：原官方readJsonObjectFileForUpdate/JsonObjectFileUnreadableError/updateJsonObjectFile与上述三个写入方hunk优先移植，坏文件报业务失败且原字节不改，ENOENT才视为空；只更改各自字段并私有原子替换。沿用现有锁能力时须明确契约，不能宣称官方hunk解决跨写者并发。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：损坏JSON、非对象JSON、权限读取失败均不写，导入/启停给明确失败；合法配置其他字段原样保留。；不存在文件可创建；替换失败保留原文；中文路径/权限模式验证。；官方updateJsonObjectFile明确不锁read-modify-write，因此并发lost update另列，不能把本项验收当并发事务验收。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：未打开项目时也能完成用户级数据迁移

**存在问题。** Onboarding允许workspacePath缺省，迁移步骤await startImportWithAdditionalSelections后会标finished；但本地该动作在缺workspacePath时直接return，用户级选项被静默跳过。服务importSelected本身已允许workspacePath可选。

官网原文：未打开项目时也能完成用户级数据迁移

官方：[packages/ui/src/hooks/useSettingsSync.ts:130 function selectionRequiresWorkspace](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/hooks/useSettingsSync.ts#L130)；[packages/ui/src/hooks/useSettingsSync.ts:138 function mergeWorkspaceRequiredResults](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/hooks/useSettingsSync.ts#L138)。

本地：`packages/ui/src/hooks/useSettingsSync.ts:393`（const startImportWithAdditionalSelections）；`packages/ui/src/onboarding/useOnboardingMigration.ts:165`（settingsSync.actions.startImportWithAdditionalSelections）；`packages/ui/src/onboarding/OnboardingDialog.tsx:51`（workspacePath?: string）。

采用与适配：原官方筛选selectionRequiresWorkspace、合并失败计数、workspaceRequiredCount及完成页提示hunk移植，保留本地不导入官方账号/provider的范围；用户级正常导入，需要项目的项显示失败/原因，不能全局return。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：零项目时用户级技能/MCP/命令成功；项目级项明确失败而非显示完成。；用户级+项目级混选结果顺序和计数对齐；切工作区/关闭窗口丢弃旧检测回包。；保留既有已选项目迁移正常路径，使用Onboarding真实界面E2E。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：父子技能现在会一起同步，不再遗漏

**存在问题。** 官方修复针对新版data-sync按项rename同棵解压树：parent先移走child、child先建目标父目录，两种顺序都可能失败。TCode旧流程用递归cp，parent带child实际落盘，随后child可能记skipped，未发现同一rename丢失路径；旧export同时选父子会重复打包字节，是独立确切问题。

官网原文：父子技能现在会一起同步，不再遗漏

官方：[packages/services/src/data-sync/skillDataSync.ts:370 const packed = selected.filter](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/data-sync/skillDataSync.ts#L370)；[packages/services/src/data-sync/skillDataSync.ts:436 const placed: PlacedSkill[]](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/data-sync/skillDataSync.ts#L436)。

本地：`packages/services/src/skill-sync/skillSyncService.ts:71`（const selected = params.skillIds.map）；`packages/services/src/skill-sync/skillSyncService.ts:448`（await cp(sourcePath, targetPath）；`packages/services/src/skill-sync/skillSyncArchive.ts:22`（export async function createSkillSyncArchive）。

采用与适配：旧技能同步采用官方最上层选中目录去重，消除父子重复打包与错误大小；统一同步整体采用最终a9 ancestor placement/深度排序/目标已有子技能保护/启用态回滚。

定制关系/纠正：旧cp未复现新rename遗漏，但重复打包是本地确切问题；成本纳入统一同步包后不重复计算。

验收：父+子同选两种顺序，归档子字节一份，父子结果分别准确；仅子、仅父均正常。；新版同步若引入：目标已有子技能不得被父覆盖删除；启用态与损坏配置失败回滚一致。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。旧cp未复现新rename遗漏，但重复打包是本地确切问题；成本纳入统一同步包后不重复计算。

### 3.17.2：长对话流式回复卡顿

**同步。** 静态确认相同全历史重复派生成本，需同步

官网原文：长对话的流式回复卡顿明显减少

官方：[packages/ui/src/v4/conversationProjectionStore.ts:287](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/conversationProjectionStore.ts#L287)；[packages/ui/src/v4/conversationTurnRenderUnits.ts:505](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/conversationTurnRenderUnits.ts#L505)；[packages/ui/src/v4/ConversationTimeline.tsx:119](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/ConversationTimeline.tsx#L119)；[packages/ui/src/v4/conversationTimelineLiveTail.ts:59](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/conversationTimelineLiveTail.ts#L59)。

本地：`packages/ui/src/v4/ConversationTimeline.tsx:107`；`packages/ui/src/v4/ConversationTimeline.tsx:428`；`packages/ui/src/v4/ConversationTimeline.tsx:447`；`packages/ui/src/v4/conversationTurnRenderUnits.ts:441`。

采用与适配：官方分区store、renderUnits、liveTail及Timeline/TurnGroup/find/插件等消费者一组移植；保留lease/stale/accepted input/identity；剔除非必需ARMS/local-ttft。

定制关系/纠正：采用官方历史/尾轮分区整组机制，不能只将overscan8改2声称修复；保持accepted input、stale/run/owner/lease与desktop-continuous/web-replayable语义。性能声明必须同条件测量，旧截图或源码不能证明毫秒收益。

验收：输出等于全量基准；尾轮delta不重复派生历史；loadOlder/rewind/find/插件卡/分屏；桌面continuous与Webreplayable

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未运行性能测量，不能报节省毫秒或宣称实际不卡顿

### 3.17.2：修复部分远程兼容性问题

**存在问题。** 官网描述宽泛，公开变更包含多种边界且与3.16.3远程条目重叠：WSL用登录shell并按首行解析身份，profile echo可污染distro；失败Promise长期缓存；SSH认证中dispose只等ready/error可永挂；SSH/WSL/Docker把null信号退出当0。上述本地旧路径仍在，源码缺失约束成立，未在实际WSL/SSH环境触发。

官网原文：修复部分远程兼容性问题

官方：[packages/server/src/remote/wsl-backend.ts:53 WSL_IDENTITY_SENTINEL](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/wsl-backend.ts#L53)；[packages/server/src/remote/ssh-backend.ts:108 failPendingConnect](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/ssh-backend.ts#L108)；[packages/server/src/remote/closeEvent.ts:51 resolveRemoteExitCode](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/closeEvent.ts#L51)。

本地：`packages/server/src/remote/wsl-backend.ts:524`（const identityOutput）；`packages/server/src/remote/ssh-backend.ts:100`（private disconnectReported）；`packages/server/src/remote/ssh-backend.ts:297`（onClose.fire(code ?? 0)）；`packages/server/src/remote/docker-backend.ts:204`（fireOnce(code ?? 0)）。

采用与适配：与3.16.3远程修复合成一个补丁包，原官方backend/closeEvent/wsl-detect/sshAuth/remotePlatformSupport及错误展示hunk最小移植；保留本地window Host/attachment和identity构造，不引入Source Server。错误类明确后再附最小可用fixture验证。

定制关系/纠正：宽泛官网描述不能证明每个hunk均属于某个内部版本；报告为首次公开a60快照，不编造内部提交。

验收：WSL profile噪音/UTF16错误输出、探测首次失败后显式重试、非法user拒绝。；SSH握手中取消立即结算，迟到ready不复活；信号退出不得成功；连接拒绝和认证失败显示对应原因。；Desktop实时链路与Web恢复链路保持各自语义，同路径不同远端identity不混用。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。宽泛官网描述不能证明每个hunk均属于某个内部版本；报告为首次公开a60快照，不编造内部提交。

### 3.17.2：回复被安全策略拦截时快速报错，不再反复重试

**存在问题。** 本地adapters未把GLM rawFinishReason=sensitive排除空回复重试，core又无content-filter/content_filter/sensitive终止判定，空正文/无工具而有reasoning的过滤回复落入suspicious empty恢复。官方返回retryable=false的ModelError且归因content_filter。用户自配GLM或兼容Anthropic/OpenAI协议也能遇到此形态，不依赖官方账号。

官网原文：回复被安全策略拦截时快速报错，不再反复重试

官方：[apps/zcode-cli/packages/adapters/src/model/runner-diagnostics.ts:435 EMPTY_COMPLETION_RETRY_EXCLUSIONS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/model/runner-diagnostics.ts#L435)；[apps/zcode-cli/packages/core/src/runtime/helpers/model-errors.ts:28 CONTENT_FILTER_FINISH_REASONS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/helpers/model-errors.ts#L28)；[apps/zcode-cli/packages/core/src/runtime/methods/turn-model-step.ts:638 isContentFilteredEmptyModelResult(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/turn-model-step.ts#L638)。

本地：`apps/tcode-cli/packages/core/src/runtime/methods/turn-model-step.ts:544`（isSuspiciousEmptyModelResult(）；`apps/tcode-cli/packages/adapters/src/model/completion-diagnostics.ts:12`（EMPTY_COMPLETION_RETRY_EXCLUSIONS）。

采用与适配：原官方三层hunk同时移植：adapter空结果排除、core错误构造、流式model.ts与turn-model-step.ts判定；本地adapter已拆分completion-diagnostics.ts，应把排除项hunk落在该实际owner，不能整文件覆盖runner-diagnostics。包括providerExecuted工具计数，不能把真实工具响应误判过滤。只对明确finishReason生效，不根据文本猜安全拦截。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：隔离模型返回other+sensitive、content-filter两种形态，模型调用恰好1次且UI显示归因错误。；普通暂时空结果仍走原有有限恢复；有正文/工具调用不被误判。；官方adapters/tests/runner-empty-completion-finish.test.ts及core/tests/runtime-model-anomaly.test.ts断言移植到隔离QA后执行。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：模型内置工具的调用过程和结果可完整显示

**存在问题。** 本地仅透传providerExecuted并从客户端执行列表过滤，缺服务端多轮结构化卡片与持久化；未知server_tool_use和裸tool_result会被AI SDK丢弃，官方Anthropic线协议兼容层改写成SDK可识别的mcp_tool_use/result并去除配对markdown副本。

官网原文：模型内置工具的调用过程和结果可完整显示

官方：[apps/zcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts:96 ProviderBuiltinToolStreamRewriter](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts#L96)；[apps/zcode-cli/packages/core/src/runtime/provider-tool-rounds/cards.ts:93 export async function startProviderToolCard](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/provider-tool-rounds/cards.ts#L93)；[apps/zcode-cli/packages/core/src/runtime/provider-tool-rounds/rounds.ts:15 export interface ProviderToolRound {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/provider-tool-rounds/rounds.ts#L15)。

本地：`apps/tcode-cli/packages/core/src/runtime/methods/model.ts:335`（providerExecuted: event.providerExecuted）；`apps/tcode-cli/packages/core/src/runtime/methods/turn-model-step.ts:661`（const executableToolCalls = toolCalls.filter）。

采用与适配：整体移植官方provider-builtin-tool-compat、adapters流式/非流式归一化、contracts类型、core provider-tool-rounds/cards和history hydration必要hunk；不重新执行provider已执行工具。保留本地禁用WebFetch/WebSearch开关，显示能力不自动启用联网内置工具。

定制关系/纠正：真实自配供应商是否发送该私有形态尚未在线验证；源码能力缺口明确，修复应按协议夹具证明，不能凭界面截图代替。

验收：流式服务端多轮完整显示调用与结果，实时/持久化/冷恢复顺序一致且不重复markdown；非流式仅验证JSON未知服务端块兼容与去重。固定a9的modelStreaming=off不切轮、正式入口不使用该路径，不声称非流多轮卡片支持。；取消/断流补中断结果，冷恢复顺序与实时相同，客户端执行器调用次数0。；内置工具未配对结果保守保留原行为；普通工具/已知SDK server tool不回归。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。真实自配供应商是否发送该私有形态尚未在线验证；源码能力缺口明确，修复应按协议夹具证明，不能凭界面截图代替。

### 3.17.2：无进展的重复执行会自动结束并提示

**存在问题。** 官方新增按session/turn统计代码哈希与结果哈希，重复代码5/15/45次、重复结果10/30/90次或调用量30/80/200等追加提示；createNoProgressGuard不抛错、不设置turn control，只授权模型可以结束。TCode已有core精确输入重复提醒，但改一字符会重置，缺相同结果维度。

官网原文：无进展的重复执行会自动结束并提示

官方：[apps/zcode-cli/packages/node-repl-host/src/no-progress-guard.ts:40 export function createNoProgressGuard](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/no-progress-guard.ts#L40)；[apps/zcode-cli/packages/node-repl-host/src/server.ts:280 const hint = noProgressGuard.observe](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/server.ts#L280)。

本地：`apps/tcode-cli/packages/node-repl-host/src/server.ts:164`（const executeJs = input.executeJs）；`apps/tcode-cli/packages/core/src/runtime/helpers/model-anomaly.ts:23`（detectRepeatedToolCallWarnings）。

采用与适配：原官方no-progress-guard与server调用点及测试最小移植，保留本地调用账本/ComputerUse桥接，不自行加次数硬中止，不声称必然自动结束。

定制关系/纠正：官网声称自动结束，公开实现只有提示，必须按源码交付提示而不发明硬停。

验收：同码、同结果、调用量阈值准确，同一次最多一个提示；不同session隔离、turn切换清零、缺turn_id不提示。；提示不把工具成功改失败、不改结果既有字段；普通长程有进展任务不强制终止。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。官网声称自动结束，公开实现只有提示，必须按源码交付提示而不发明硬停。

### 3.17.2：错峰套餐到期后不再自动续费

**不适用。** 官方把过期票据从自动retake改失败终态，仅用户Continue补票；TCode没有offPeakTaskService运行时，只有历史repo与防接线守卫，无法发生官方套餐自动补号收费路径。

官网原文：错峰套餐到期后不再自动续费

官方：[packages/services/src/session/offPeakTaskService.ts:517 async handleTicketExpiredDuringRun](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/session/offPeakTaskService.ts#L517)。

本地：`packages/services/src/session/offPeakInert.test.ts:53`（test(）。

采用与适配：不恢复offPeak任务、套餐或凭据逻辑；保留历史读取和offPeakInert守卫。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：offPeakInert/officialMcpInert及遥测守卫在实施后仍通过。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：Windows遮挡恢复显示

**同步。** 静态确认缺同一focus恢复路径，需最小同步

官网原文：Windows 窗口被其他程序遮挡后恢复正常显示

官方：[packages/desktop/src/main/desktopWindowChrome.ts:269](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/desktopWindowChrome.ts#L269)。

本地：`packages/desktop/src/main/desktopWindowChrome.ts:154`；`packages/desktop/src/main/desktopWindowChrome.ts:464`。

采用与适配：仅增加官方focus监听复用scheduleRepaint；不禁用全局硬件加速或新增恢复框架，去掉内部编号注释。

定制关系/纠正：采用官方focus监听及两次有界重绘，保持destroyed检查；不引入不存在的PresentationRecovery，不关GPU加速。

验收：focus触发有界重绘；Windows遮挡Alt-Tab/通知；show/resized仍有效；销毁不重绘

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未验证特定IntelGPU实机现象；旧草稿引用的PresentationRecovery文件当前不存在

### 3.17.2：删除项目后新建任务失败

**同步。** 静态确认保留历史projectId被新任务继承的完整失败链，必须同步

官网原文：删除项目后可正常新建任务

官方：[packages/ui/src/root/useRootWorkspaceActions.ts:346](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/root/useRootWorkspaceActions.ts#L346)。

本地：`packages/ui/src/root/useRootWorkspaceActions.ts:228`；`packages/services/src/project-storage/repository.ts:279`；`packages/services/src/project/index.ts:244`；`packages/ui/src/v4/SessionPane.tsx:489`。

采用与适配：隐式继承时按本地只读快照校验同Host有效项目，官方deleted过滤最小适配；显式无效目标仍报错，查询失败不假删，不改远端路由，不清正文附件。

定制关系/纠正：采用官方隐式继承时同Host有效未删除项目校验；本地projectDirectory快照需保留Host/identity；查询失败不能冒充项目已删；显式无效project仍报错；用户正文附件不丢。

验收：历史项目软删后快捷键新建可提交；草稿输入保留；显式deleted仍错误；读取失败不清有效归属；远端不回退本机

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：macOS包中英文语言资源丢失

**同步。** 静态确认同一mac语言名配置缺口，需同步

官网原文：修复 macOS 安装包丢失中英文语言资源的问题

官方：[packages/desktop/electron-builder.config.js:863](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/electron-builder.config.js#L863)。

本地：`packages/desktop/electron-builder.config.js:471`。

采用与适配：仅补mac.electronLanguages=['en','zh_CN']；不要求升级Electron44/macOS13；若另升Builder，连同afterExtract许可证路径适配。

定制关系/纠正：本地Builder26.8.1严格语言名与mac .lproj存在同风险；采用mac en/zh_CN白名单。26.17有归一匹配，不把旧版本bug机制强套新版；这项可先于Electron升级独立采用。

验收：mac最终包两类lproj存在；真实系统/视频控件文案；Windows/Linux pak保持

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。已确认锁定构建库原函数在记录型FS夹具的行为；未验证真实macOS产物

### 3.17.2：安装包体积减小

**同步适用打包裁剪。** 有相同打包配置缺口，但当前包混入量待查；建议产物优化

官网原文：安装包体积明显减小

官方：[packages/desktop/electron-builder.config.js:251](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/electron-builder.config.js#L251)。

本地：`packages/ui/package.json:73`；`packages/desktop/electron-builder.config.js:223`；`packages/desktop/package.json:32`。

采用与适配：采用官方构建期依赖排除和@babel/runtime反向包含规则，按本地锁定版本与升级版本分别核对真实包清单；保留固定资源、许可证、Agent和插件闭包。实施前/后同工具链产物比较，不用官方24MB代替本地数据。

定制关系/纠正：旧稿conditional不得成为跳过适用修复的理由；代码规则纳入，同一实际混包与具体节省体积仍待最终包证据。

验收：同条件包前后清单和大小；必要runtime保留；安装启动与关键功能；无固定资源丢失

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未核查当前0.0.17最终包；Builder26.17 collector与当前26.8.1有差别

### 3.17.2：浏览器附件链接反复下载

**同步。** 静态确认加载前写可恢复URL的同一问题，需同步

官网原文：浏览器附件链接不再被反复下载

官方：[packages/ui/src/browser-use/UnifiedBrowserView.tsx:232](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/browser-use/UnifiedBrowserView.tsx#L232)；[packages/desktop/src/main/desktopWindowChrome.ts:376](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/desktopWindowChrome.ts#L376)；[packages/desktop/src/main/browserView/browserGuestManager.ts:4219](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/browserView/browserGuestManager.ts#L4219)；[packages/shared/src/channels.ts:443](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/shared/src/channels.ts#L443)。

本地：`packages/ui/src/browser-use/UnifiedBrowserView.tsx:232`；`packages/ui/src/browser-use/UnifiedBrowserView.tsx:830`；`packages/ui/src/browser-use/UnifiedBrowserView.tsx:869`；`packages/ui/src/browser-use/UnifiedBrowserView.tsx:1096`。

采用与适配：整组移植will-download通道/平台/preload、下载ERR_FAILED分类、提交URL唯一写入、human tab rebind边界；保留本地popup sessionStorage和scope。

定制关系/纠正：整组采用官方下载事件、ERR_FAILED分类、仅已提交URL可恢复及human-tab重绑边界；保留本地popupSessionStorageTransferId与sessionStorage继承，不整文件覆盖。

验收：下载一次后切tab/恢复不重复；普通失败仍报错；redirect/正常页面恢复；popup继承保留；监听释放

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段未启动浏览器实测

### 3.17.2：微信自动化任务结果推送

**不适用；官方修复归因仍有缺口。** 本地已移除不适用；官方本版具体修复位置公开证据不足

官网原文：微信自动化任务的结果推送恢复正常

官方：[packages/services/src/bots/providers/weixinProvider.ts:610](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/bots/providers/weixinProvider.ts#L610)；[packages/desktop/src/host/cronBotDelivery.ts:23](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/host/cronBotDelivery.ts#L23)。

本地没有该可达实现；有界目录检索见下。

有界检索范围（目录，无源码行锚点）：`packages/services/src` 无bots/weixin服务实现。

采用与适配：不恢复微信外联。保留官方映射缺口：weixinProvider、weixinChannelRuntime、groupResultDelivery、cronBotDelivery、cronRunLifecycle在3c5→a60→a9无源码变化；基线已使用/sendmessage/context_token。

定制关系/纠正：本地不可达且恢复微信外联不在本轮内网定制边界。官方目标有功能但关键文件与3.16.2无delta，不能以基线已有sendmessage实现冒称本次修复。

验收：同步不恢复bots服务或微信请求

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。不能用基线已有实现或删除的测试冒称3.17.2修复

### 3.17.2：修复会话切换与恢复时的归属问题，避免串到其他会话

**存在问题。** 本地activeSession复用及冷恢复无官方新增activate前精确workspace/identity/remoteSessionId预检，子会话只继承执行cwd、缺绑定workspace identity与持久父链目录来源，resume可把Bash cd后的child当另一个工作区；首次wireClient捕获workspace不适于官方共享多工作区client。最后一项在TCode每工作区运行时边界不能直接按官方共享Source Server改造。

官网原文：修复会话切换与恢复时的归属问题，避免串到其他会话

官方：[apps/zcode-cli/packages/bootstrap/src/zcode-protocol/server-operations.ts:1741 export async function validateSessionActivationWorkspace](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol/server-operations.ts#L1741)；[apps/zcode-cli/packages/bootstrap/src/session-lifecycle/controller.ts:23 export class SessionLifecycleController implements SessionLifecycle {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/session-lifecycle/controller.ts#L23)；[apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts:316 workspacePath: this.config.workspacePath](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts#L316)。

本地：`apps/tcode-cli/packages/bootstrap/src/tcode-protocol/server-operations.ts:1439`（export async function activateSessionForResume）；`apps/tcode-cli/packages/core/src/runtime/methods/subagent.ts:266`（workingDirectory: request.workingDirectory）；`packages/services/src/tcode-agent/tcodeAgentService.ts:1849`（function wireClient(）。

采用与适配：优先移植官方validateSessionActivationWorkspace/resolvePersistedDirectorySession、协商sessionDirectorySource并将目录来源与实际session id分开；子runtime补workspacePath/identity继承。生命周期controller只纳入实际并发初始化/关闭必需hunk，保留owner/lease、CommandInbox、stale run和本地无Source Server架构。共享client登记路由仅在当前调用链确有共享时接入，不能新增共享状态为补丁造前置。

定制关系/纠正：当前未运行无害竞态夹具；不能把所有官网串会话现象均判为TCode已复现。

验收：同路径不同identity拒绝恢复，active会话错误restart请求不得先释放合法实例；旧本地无identity fallback和旧WSL修复保留。；子会话在cd后恢复继承父项目目录来源，不生成新主任务；父链删除/环/跨identity拒绝。；并发create/resume/restart关闭无僵尸runtime或迟到投影，desktop-continuous与web-remote-replayable分别验证。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。当前未运行无害竞态夹具；不能把所有官网串会话现象均判为TCode已复现。

### 3.17.2：Windows x64包混入不兼容组件

**同步官方通用平台裁剪及产物验收。** 官方修复已定位；本地同一实际混包尚未确认

官网原文：修复 Windows 64 位安装包可能混入不兼容组件的问题

官方：[packages/desktop/scripts/packaged-platform-dependency-prune.mjs:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/scripts/packaged-platform-dependency-prune.mjs#L1)；[packages/desktop/electron-builder.config.js:464](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/electron-builder.config.js#L464)；[packages/desktop/scripts/packaged-sourcemap-cleanup.mjs:98](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/scripts/packaged-sourcemap-cleanup.mjs#L98)。

本地：`pnpm-lock.yaml:1`；`packages/desktop/scripts/desktop-native-package-policy.mjs:15`；`packages/desktop/electron-builder.config.js:432`。

采用与适配：采用官方os/cpu通用裁剪、staging回调、repack及旧unpacked清理，适配TCODE开关并在发布流程显式决定启用；保留本地Canvas/node-pty native policy。先检查当前产物，不把没有sharp依赖写成所有跨平台污染都不可能；兼容组件不可误删。

定制关系/纠正：旧稿只列条件加固且可延后，改纳入同步计划；当前实际是否混包和收益仍未实测，需与源码机制区分。

验收：相容/不相容/无声明包夹具；嵌套依赖；旧unpacked清理；真实x64包检查与启动

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。上游具体夹具sharp-ia32/linux-arm本地依赖不存在；不能以缺脚本认定当前包有bug

### 3.17.2：取消托盘红点并保留任务栏未读

**同步。** 当前确有红点；属产品行为调整，建议确认采纳

官网原文：托盘图标不再显示未读红点，未读状态仍可在任务栏查看

官方：[packages/desktop/src/main/desktopTray.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/desktopTray.ts#L1)；[packages/desktop/src/main/desktopWindowLifecycle.ts:369](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/desktopWindowLifecycle.ts#L369)；[packages/desktop/src/main/unreadBadge.ts:178](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/unreadBadge.ts#L178)。

本地：`packages/desktop/src/main/desktopWindowLifecycle.ts:359`；`packages/desktop/src/main/desktopTray.ts:123`。

采用与适配：采用官方删除hunk；dep-refs核实失效导出引用；保留任务栏/Dock和未读状态，不把产品变化描述成数据缺陷。

定制关系/纠正：旧稿optional/需再选择改同步，按官方删除hunk及引用清理；这是明确产品行为调整，不称数据损坏修复。

验收：托盘原图不带红点；任务栏仍提示；多窗口/清零/最小化恢复；托盘菜单可用

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：修复计划模式下可能放行高风险操作的问题

**存在问题。** 本地Plan直接替换基础模式：readOnly不检查needsApproval、非destructive MCP直接allow；模型可无需审批EnterPlanMode后调用node_repl js或需审批WebFetch/MCP，造成Plan比build更宽。源码确认缺失约束/绕过路径，尚未实机执行危险操作。

官网原文：修复计划模式下可能放行高风险操作的问题

官方：[apps/zcode-cli/packages/core/src/permission/service.ts:498 private checkPlanMode(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/permission/service.ts#L498)；[apps/zcode-cli/packages/core/src/tool/executor/permission-flow.ts:254 decision.optionsPolicy](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/permission-flow.ts#L254)。

本地：`apps/tcode-cli/packages/core/src/permission/service.ts:447`（private checkPlanMode(）；`apps/tcode-cli/packages/core/src/tool/executor/permission-model-review.ts:7`（const REVIEWABLE_RULES）；`apps/tcode-cli/packages/core/src/tool/executor/permission-request.ts:65`（params.approval?.optionsPolicy）。

采用与适配：优先官方a9完整hunk：Plan gate只收紧，返回undefined后继续原模式；MCP非只读在build/edit Plan单次ask且no-always-allow；guardedSingleUseAsk保留；destructive拒绝。将decision.optionsPolicy贯通本地permission-flow/request/broker/UI，保留0.0.16模型代审且Plan不进入代审，Hook/project规则顺序按官方现有契约，不扩大重构。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：build/edit + Plan下js/MCP写工具需单次审批，readOnlyHint不能取消原审批；destructive拒绝；yolo+Plan亦不能执行普通写工具。；Plan ask不展示始终允许/完全访问；guarded危险规则仍单次人工确认，模型代审不会放宽。；项目deny/ask、Hook修改输入重判、权限恢复与冷恢复投影不绕过Plan；移植官方permission-service/guarded-mode断言并补TCode代审集成用例。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：子任务权限与主会话保持一致，计划模式下同样受限

**存在问题。** Explore默认yolo且重建默认PermissionService，父allowed/disallowed/会话授权不继承；自定义/插件profile acceptEdits/auto可越过Plan，插件bypassPermissions可从build提权；恢复child保留旧落盘权限未覆盖父当前状态。workflow actor是另一路径，已有run-launched权限快照，官方本次未改变其plan排除设计，不能把所有workflow都改成即时继承。

官网原文：子任务权限与主会话保持一致，计划模式下同样受限

官方：[apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts:619 function resolveSubagentPermissionMode(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts#L619)；[apps/zcode-cli/packages/bootstrap/src/subagents.ts:217 permissionModeRestrictOnly: true](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/subagents.ts#L217)；[packages/shared/src/subagent-profile.ts:25 permissionModeRestrictOnly](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/shared/src/subagent-profile.ts#L25)。

本地：`apps/tcode-cli/packages/core/src/runtime/methods/subagent.ts:340`（permissionService: builtInExplore）；`apps/tcode-cli/packages/core/src/runtime/methods/subagent.ts:536`（function resolveSubagentPermissionMode(）；`apps/tcode-cli/packages/bootstrap/src/subagents.ts:215`（profile: result.profile）；`apps/tcode-cli/packages/bootstrap/src/app/workflow-actor-permission.ts:71`（workflowActorPermissionPolicy）。

采用与适配：原官方Explore继承父模式与PermissionService、插件permissionModeRestrictOnly+restrictPermissionMode、childExecutionState及resume.executionStateOverride和必要types/parser hunk整体移植；用户自定义profile与插件restrictOnly边界按官方保留。检查所有Agent/Explore同步后台入口共用createDefaultSubagentPort。workflow actor保留创建时快照语义，以Plan不准创建执行型工作流为前置验证，不做未经批准的规则改写。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：父build/edit/guarded/Plan下Explore、插件general-purpose、自定义profile和恢复child分别验证。；父工具deny/allow会话授权对子生效；插件bypass不能提权；Plan child不能写；恢复前父降权后child按本次权限。；脚本工作流/动态workflow已有run权限快照不被当前UI模式误覆盖，Plan发起执行型workflow仍被阻止。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：限制本地网页预览可访问的范围，提升安全性

**存在问题。** TCode允许内置浏览器直接file:导航，普通sandbox并不去掉file页跨文件权限；缺官方对file协议的封锁和目录签名授权。现有localMediaPreviewProtocol只授权图片/视频等媒体精确路径，不保护HTML页面关联资源读取。

官网原文：限制本地网页预览可访问的范围，提升安全性

官方：[packages/desktop/src/main/browser-local-preview/index.ts:21 export function createBrowserLocalPreview](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/browser-local-preview/index.ts#L21)；[packages/desktop/src/main/browser-local-preview/index.ts:100 export function installBrowserLocalPreview](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/browser-local-preview/index.ts#L100)。

本地：`packages/ui/src/embeddedBrowserHelpers.ts:61`（ALLOWED_BROWSER_PROTOCOLS）；`packages/ui/src/browser-use/UnifiedBrowserView.tsx:842`（await webview.loadURL(nextUrl)）；`packages/desktop/src/main/index.ts:40`（EMBEDDED_BROWSER_PARTITION）。

采用与适配：原官方browser-local-preview模块+scheme注册+IPC契约/preload/platform bridge+所有导航入口hunk移植；只作用内置浏览器partition，原file handler先封住；HMAC绑定目录、realpath/symlink/UNC/隐藏/父路径拒绝，Host验证guest归属与导航代际。复用IPlatformService，不直接window.tcode。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：本地HTML与同目录普通CSS/图片可用；父目录/隐藏文件/根目录/UNC/junction越界/伪签名拒绝。；GET/HEAD外拒绝，错误归属webContents不能导航，迟到旧请求不覆盖新页面。；浏览器自动化、人类输入URL、卡片/文件树打开、刷新/恢复均经同一loader；Web非桌面提示保持。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：MCP 启动失败时显示更具体的原因和解决办法

**存在问题。** 本地已有stderr诊断日志，但failed status.error仍只有displayMessage，常见缺依赖只返回Connection closed；官方把同次连接脱敏/去ANSI/限长stderr带给设置页，并按稳定failureKind给解决建议。

官网原文：MCP 启动失败时显示更具体的原因和解决办法

官方：[apps/zcode-cli/packages/adapters/src/mcp/index.ts:1912 const statusMessage =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/index.ts#L1912)；[packages/ui/src/settings/McpFailurePresentation.tsx:7 export function resolveMcpFailureMessageId(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/McpFailurePresentation.tsx#L7)。

本地：`apps/tcode-cli/packages/adapters/src/mcp/index.ts:1882`（error: displayMessage）；`apps/tcode-cli/packages/adapters/src/mcp/index.ts:2441`（function sanitizeMcpStdioStderr）；`packages/ui/src/settings/McpFailurePresentation.tsx:7`（export function resolveMcpFailureMessageId(）。

采用与适配：优先a9 statusMessage与sanitize修复、McpFailurePresentation/locales hunk，不引入官方鉴权/套餐提示入口；不按stderr文本改变分类或自动重试。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：无害MCP stderr报缺包/路径错误，UI失败摘要+详情具体可见；Bearer、JSON/引号含空格密码和query凭据整体遮盖。；ANSI去除、限长，中文可读；恢复成功清旧诊断，失败分类/取消/清理不改变。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：收紧 MCP 设置检测权限，仅限已注册的工作区

**不适用。** 官方问题是mcp-status独立控制面反向索取官方身份头时按Host登记的目标路由；只允许已登记workspace且consumer=mcp-server，禁止反向请求补登记。TCode官方JWT签发器永久返回official_auth_unavailable，Internet官方Origin拒绝，不存在可释放的官方凭据链路。

官网原文：收紧 MCP 设置检测权限，仅限已注册的工作区

官方：[packages/services/src/zcode-agent/zcodeAgentService.ts:2744 const mcpStatusAuth =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/zcode-agent/zcodeAgentService.ts#L2744)；[docs/runtime-tools/mcp-status-list-control-plane.md:34 ### 官方 MCP 的反向授权路由](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/runtime-tools/mcp-status-list-control-plane.md#L34)。

本地：`packages/services/src/official-mcp/officialMcpCredentials.ts:22`（export function createOfficialMcpAuthHeadersResolver）；`packages/services/src/tcode-agent/tcodeAgentService.ts:3012`（async function getMcpStatusClient）；`packages/shared/src/officialMcpInert.test.ts:28`（默认内网端点）。

采用与适配：不恢复官方身份头/账号/Source Server为修复制造前置；保留fail closed和守卫。通用client目标登记若为其它已确认归属修复必需，可仅移植无敏感官方分支的路由约束，不把官方成功鉴权验收加入本地。

定制关系/纠正：此条不等同工作区MCP声明手动信任；后者是另一项未列changelog的安全变化，单列如下。

验收：未登记/跨identity官方身份请求不得读取凭据或发互联网请求，officialMcpInert保持。；MCP状态刷新仍使用正确目标，不污染聊天owner。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。此条不等同工作区MCP声明手动信任；后者是另一项未列changelog的安全变化，单列如下。

### 3.17.2：自定义命令中的脚本改为经权限确认后执行

**存在问题。** 本地解析slash command时在turn创建前直接执行inline/fenced ! shell展开，绕开Bash工具权限/Plan/模型代审。官方删除custom-command-shell-expansion执行器，将正文shell块改写为带来源的Bash步骤，再走统一工具审批。

官网原文：自定义命令中的脚本改为经权限确认后执行

官方：[apps/zcode-cli/packages/contracts/src/commands/index.ts:178 export function handOffCustomCommandShellBlocks](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/contracts/src/commands/index.ts#L178)；[apps/zcode-cli/packages/bootstrap/src/custom-command-prompt.ts:24 解析只改写文本](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/custom-command-prompt.ts#L24)；[apps/zcode-cli/packages/cli/src/custom-command-expand.ts:1 handOffCustomCommandShellBlocks](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/cli/src/custom-command-expand.ts#L1)。

本地：`apps/tcode-cli/packages/bootstrap/src/custom-command-prompt.ts:39`（if (options.executionPort)）；`apps/tcode-cli/packages/bootstrap/src/custom-command-shell-expansion.ts:122`（const result = await input.executionPort.run(）。

采用与适配：原官方contracts handOff+bootstrap/CLI两入口+调用方去executionPort和专用执行器删除整体移植；先转换command正文后替换用户参数，不能把参数中的!反引号提升为新脚本。保留TCODE/CLAUDE变量兼容，未可解析变量显示未执行；审批必须覆盖实际命令全文。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：解析含无害标记脚本时落盘副作用0，直到模型调用Bash且权限批准才执行。；Plan禁止写动作，拒绝后不执行；inline/fenced、参数注入、插件变量、缺变量、空块分别验证。；应用/CLI两条路径保持一致，TCode edit模型代审按既有策略仅处理可代审普通Bash，不跳过强制确认。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：修复 Windows 上插件命令路径导致脚本出错的问题

**存在问题。** 官方修复针对新shell-handoff把插件根路径直接写入Bash正文：Windows反斜杠会被Git Bash去掉；最终官方改为正斜杠并按原命令引用保留。本地旧执行器通过环境变量提供根路径，不能单独宣称本地已经同样路径报错；但采用安全handoff后必须一起迁入此修复。

官网原文：修复 Windows 上插件命令路径导致脚本出错的问题

官方：[apps/zcode-cli/packages/contracts/src/commands/index.ts:233 value = value.replaceAll](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/contracts/src/commands/index.ts#L233)。

本地：`apps/tcode-cli/packages/bootstrap/src/custom-command-shell-expansion.ts:178`（set.CLAUDE_PLUGIN_ROOT）。

采用与适配：与custom-command-shell-approval同批移植最终a9解析/变量替换函数与测试，不额外发明全局路径替换；仅识别Windows绝对路径，URI/普通文本不改。

定制关系/纠正：保留Hub、identity、owner/lease与既有平台边界；具体见对应工作组。

验收：C盘路径含中文/空格，带引号和不带引号模板均按官方契约处理；审批所见与实际执行同一命令。；POSIX路径、CLAUDE/TCODE_PLUGIN_ROOT/DATA和参数文本互不误改。

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。

### 3.17.2：Windows默认应用打开部分文件失败

**本地现有默认打开等价，新增关联体系时带入官方修复。** 官方IAssocHandler正斜杠回归本地不可达，现有默认打开已normalize

官网原文：修复 Windows 上部分文件无法用默认应用打开的问题

官方：[packages/desktop/src/main/file-open-apps/windows.ts:143](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/file-open-apps/windows.ts#L143)；[packages/desktop/src/main/file-open-apps/native.ts:90](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/file-open-apps/native.ts#L90)；[docs/file-preview-open-apps.md:39](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/file-preview-open-apps.md#L39)。

本地：`packages/desktop/src/main/desktopMainIpcHelpers.ts:39`。

有界检索范围（目录，无源码行锚点）：`packages/desktop/src/main` 未引入file-open-apps/IAssocHandler。

采用与适配：本条不改现有默认打开代码；可做中文/空格/正斜杠定向回归。完整系统关联菜单属于另行选择的新能力，引入时带官方规范化和opaque ID验证。

定制关系/纠正：本地没有官方file-open-apps新增服务，具体正斜杠IAssocHandler回归不可达；保留真实默认打开路径回归，不为该修复强引完整关联菜单。若本轮相邻功能接入任何官方关联路径则必须采用Path.GetFullPath/win32.normalize修复。

验收：保留当前规范化路径；不因修复强引入系统关联服务

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。不等于声称所有Windows关联失败均不存在

### 3.17.2：macOS部分应用图标空白

**同步。** 静态确认透明PNG当成功且任意安全bundle路径可达，需同步

官网原文：修复 macOS 上部分应用图标显示空白的问题

官方：[packages/desktop/src/main/editors.ts:590](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/editors.ts#L590)。

本地：`packages/desktop/src/main/editors.ts:603`；`packages/desktop/src/main/applicationIcons.ts:222`；`packages/ui/src/ToolCallBlocks/renderers/cuaListDetails.tsx:127`。

采用与适配：官方alpha检测、NSWorkspace异步32px渲染和Promise缓存最小hunk；保留TCode Windows AUMID及locator权限；不依赖file-open-apps或Electron44。

定制关系/纠正：本地仅isEmpty不能识别透明PNG，任意安全bundleId输入可达；采用官方alpha检测/NSWorkspace/Promise缓存与失败逐出，保留Windows AUMID定制。

验收：透明触发回退；非透明不回退；并发缓存；失败可重试；mac真实Books/应用；Windows不退化

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未运行mac实机图标验证

### 3.17.2：产物卡片偶发不刷新

**同步。** 静态确认staleRevision后缓存空集合的同一链，需同步

官网原文：修复产物卡片偶尔不刷新的问题

官方：[packages/ui/src/v4/useAssistantPreviewCardsForRow.ts:38](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/useAssistantPreviewCardsForRow.ts#L38)。

本地：`packages/ui/src/v4/useAssistantPreviewCardsForRow.ts:88`；`packages/ui/src/v4/useAssistantPreviewCardsForRow.ts:111`；`packages/ui/src/v4/SessionPane.tsx:1647`。

采用与适配：直接采用官方shouldResyncForStaleAuthority有界3次重试150/300/450ms和timer清理；保留reverted/Office/远端抑制，不依赖整卡点击或关联菜单。

定制关系/纠正：采用官方shouldResyncForStaleAuthority专用最多3次150/300/450ms重试与timer销毁；普通错误不重试，reverted立即抑制；不能泛化成所有RPC盲重试。

验收：stale后成功显示；最多初次+3次；普通错误不重试；切任务卸载不回写；reverted立即隐藏；真实Agent末轮文件卡

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。本阶段仅检查源码/调用链，未完成产品运行或目标平台验收

### 3.17.2：Electron 44、Chromium 152 与 macOS 13 最低系统要求

**纳入独立升级工作包，需确认平台支持取舍。** 独立兼容性决策，普通修复不依赖先升级Electron44

官网原文：macOS平台本版本及以后版本基于 Electron 44（Chromium 152），最低系统要求为 macOS 13 (Ventura)。macOS 12 (Monterey) 及更早版本不再支持。

官方：[packages/desktop/package.json:118](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/package.json#L118)；[packages/desktop/electron-builder.config.js:610](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/electron-builder.config.js#L610)。

本地：`packages/desktop/package.json:80`；`packages/desktop/electron-builder.config.js:475`。

采用与适配：规划同步官方Electron44.7.0/Builder26.17.0及读取package版本、许可证afterExtract等必要配套；保留Hub更新源、签名现状与零外联守卫。macOS13下限是停止支持旧系统的产品取舍，实施前单独确认；普通修复无须等此升级。

定制关系/纠正：旧稿optional不再作为排除；这是独立支持范围事项，不能把官方macOS声明套用为Windows/Linux全部最低系统要求，也不能未经确认删除旧平台支持。

验收：版本和运行时一致；Windows命名管道预检及node-pty；macOS最终包与支持下限；Chromium/Electron零外联；安装升级数据保留

证据限制：源码与调用链静态核对；未运行产品/平台最终包验收。未构建Electron44包，不能宣称兼容；不顺带修改macOS下限

## 官网外已核对的实质diff

这是按功能与风险审计的范围，不声称对5546个变更文件每行完成审核。测试批量删除、生成拆分及无产品含义格式变化不整体照搬。额外变化中适用项同样同步；所有者与费用按工作组合并。

| 改进                               | 处理     | 机制与采用方式                                                                                                                                                                                                                                      | 工作组                                  |
| ---------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| sed只读分类脚本执行缺口            | 存在问题 | 成套采用最终官方sed白名单与flags，保留既有Bash AST argv；与Plan权限验收共享，不能仅修Plan总闸而留只读错误分类。                                                                                                                                     | 权限、脚本和子代理继承                  |
| 自动Git快照执行来源和环境隔离      | 存在问题 | 完整采用官方PATH绝对git、安全参数/env、禁hook/fsmonitor副作用、GIT配置镜像/污染清除、取消/超时，保留本地中文日志。                                                                                                                                  | 自动Git安全                             |
| 真实仓库识别和动态上下文公告       | 存在问题 | 采用真实路径.git文件识别、字段并行采集、contextSourcePort动态environment/model/date/style/skills公告及compact重述/resume刷新；父子共用now，保留system-role与AGENTS层次和身份。                                                                      | 上下文公告、Read与压缩恢复              |
| Read范围视图和并发快照顺序恢复     | 存在问题 | 采用snapshotIndex/requestedPath/range-full末次写入、跳过unchanged伪快照、retainContextSeeds/restoredFromSession；同步Read/Write/Edit/内联workflow快照写方及resume/rewind。                                                                          | 上下文公告、Read与压缩恢复              |
| 压缩后文件恢复遵守当前Read deny    | 存在问题 | 采用官方先选后重读当前磁盘、原始与规范化path deny、指令/plan/MEMORY排除、预算与持久成功后更新live表；不弹审批、不跑Hook，不新增状态owner。 新压缩公告/摘要采用commitMessageBundle同一同步事务，失败回滚，不另造连接锁。                             | 上下文公告、Read与压缩恢复              |
| Read空文件和非首行部分视图提示     | 存在问题 | 采用最终Read formatter、partialViewNotice批次附件与结果结算，不能削弱token上限。                                                                                                                                                                    | 上下文公告、Read与压缩恢复              |
| MCP池连接与单lease取消归属         | 存在问题 | 移植官方pool controller/lease signal、assertOpen/可取消wait、先记ref后await、session即时关闭/错误汇总；保留本地maintenanceGeneration/activeCalls/共享宿主维护，不整文件覆盖。                                                                       | MCP离线Node、诊断、隔离与取消           |
| Runtime关闭和退役等待真实资源释放  | 存在问题 | 采用owned-work集合和幂等close/retire、封准入→取消/等待工具/child/辅助任务→MCP/execution/REPL/browser→store顺序；联动session生命周期controller/App.close/CommandInbox，不改变owner/lease。                                                           | 会话归属与完整资源关闭                  |
| 子代理资源所有权与独立模型准入     | 存在问题 | 采用ownedRuntimes、runner track/close与child close/retire、bootstrap按父session提供admission；同subagent.ts与权限继承一位owner整合，保留model-review/provider配置。                                                                                 | 会话归属与完整资源关闭                  |
| 脚本与动态工作流关闭创建竞态       | 存在问题 | 采用shutdown/running/children、creation tracking、quiescence release ledger/drain及幂等retry；world-read/artifact publish纳入在途工作，保留journal owner和run权限创建快照。                                                                         | 会话归属与完整资源关闭                  |
| Hook显式onError deny               | 存在问题 | 完整采用onError schema/contracts/config/信任摘要/UI字段与runner；仅PreToolUse显式deny生效，默认行为兼容，取消仍是取消。                                                                                                                             | Hook错误策略、上下文和预算              |
| Hook附加上下文拆分与超限持久化     | 存在问题 | 采用独立投影与统一持久外壳，先过滤CUA凭据再写盘、失败有说明截断、UTF16高代理保护，结算和UI同步。                                                                                                                                                    | Hook错误策略、上下文和预算              |
| Bash错误尾部及中文二次预算         | 存在问题 | 采用execution contracts/collector/adapter/Bash formatter/isModelContentBounded局部门控；不对所有工具跳预算。                                                                                                                                        | Bash尾部和消息前置校验                  |
| Bash cwd保留workspace根路径写法    | 存在问题 | 采用官方findContainingPair仅做边界判断，写回原workspaceRoot+relative，保持main/child限制。                                                                                                                                                          | 上下文公告、Read与压缩恢复              |
| 手动与排队压缩冻结模型选择         | 存在问题 | 采用payload executionState/modelSelection接收边界冻结、intent持久及提升复用；不消费草稿mode/Plan，保留CommandInbox和两种delivery。                                                                                                                  | 可信自动化自暂停和压缩模型冻结          |
| 自动化自暂停与可信身份全链         | 存在问题 | 采用无id输入工具+Host条件pause+用户恢复、显式可信automationId来源/队列/流式结算传递；保留CronCreate防递归，不从模型正文猜目标。                                                                                                                     | 可信自动化自暂停和压缩模型冻结          |
| SendMessage空白输入在Hook前拒绝    | 存在问题 | 采用RuntimeInputSchema和validateInput前置工具错误；保留正文有效空白/目标owner，不trim改写消息。                                                                                                                                                     | Bash尾部和消息前置校验                  |
| 过滤空assistant后的用户消息合并    | 存在问题 | 直接采用最终归一化函数及测试，与provider工具卡去重一起验证，不重写全部历史。                                                                                                                                                                        | 过滤终止、服务端工具轮与历史归一化      |
| REPL主线程可信调用账本             | 存在问题 | 成套采用call-ledger/cua-broker/browser proxy/result与worker最小环境；保留原生独立分发、session信任、latest exact raster成对过滤/去重，不引入session-features使用上报。                                                                              | REPL可信账本与无进展提示                |
| 项目MCP及目录插件显式信任          | 存在问题 | 完整采用来源标注/digest/user trust/connect gate/UI审核撤销，保留Hub内置可信分发与远端identity；总体计划审批需明确旧“开箱即用”改为官方显式信任语义。                                                                                                 | 项目声明信任和配置作用域                |
| 个性化编辑既有用户AGENTS           | 存在问题 | 采用PersonalizationSection/get/save，写已有用户AGENTS路径，100KB UTF8/FIFO/首次mkdir→锁→0600私有原子写；保留system-role及workspace指令层次。UI/后端同包不重复算。                                                                                   | 个性化用户指令编辑                      |
| 保活终端服务重绑和迟到输出隔离     | 存在问题 | 采用connection rebind/代际回调与workspace/namespace/owner约束，适配window Host注册表，不引入外部relay或手机229专项。                                                                                                                                | 保活终端代理重绑                        |
| 会话能力标签及使用数据请求头       | 不适用   | 不移植标签持久化及x-zcode-session-features头，ledger独立纳入；保留内网Hub最小模型用量原合同。                                                                                                                                                       | 边界保留                                |
| 手机ghost预测及229键输入           | 不适用   | 不引入手机预测后台模型请求/229专项；通用终端重绑已纳入，Web replayable协议边界保留。                                                                                                                                                                | 边界保留                                |
| 项目配置不能改写用户运行参数       | 存在问题 | 完整采用scope参数→project pick/strip→loadProjectFile链，允许MCP/Hook/skill/command及plugins.enabled/options，skills仅绝对路径；用户域全部配置不变。和workspace MCP trust同包，防止“信任了MCP”被扩大成可改全局运行环境。                             | 项目声明信任和配置作用域                |
| MCP文件配置保留已支持isolation字段 | 存在问题 | 采用最终字段schema和config→McpServerConfig透传，与池/独立文档宿主边界回归，默认隔离策略不变。                                                                                                                                                       | MCP离线Node、诊断、隔离与取消           |
| 草稿MCP App完全访问授权与首发提升  | 存在问题 | 完整采用草稿pane registry/retain/失效、同session提升、pending session persistence等待、sessionPersisted写分支及appliedGrants保存event；不得为授权提前伪建正式任务，保留Composer/Host真实权限owner。UI域统一整合本包。                               | 草稿MCP App和授权首发                   |
| 项目永久清理的会话文件所有权执行面 | 存在问题 | 成套采用SessionDataFilesPort+protocol、附属child task types、artifact URI引用固定点保护、running整树保留、resident释放、先删应用自有文件再删DB、memory直接子目录边界与symlink不跟随；适配本地TaskIndexRepo/多root/远端Host，归UI项目管理同一owner。 | 完整项目批量管理、清理与目录/新任务修复 |

### 关联改进：sed只读分类脚本执行缺口

本地只排除-i及部分w，漏e、s///e与后置-e。纯分类探针三项本地false/官方true；没有执行任何sed。

官方：[apps/zcode-cli/packages/core/src/tool/handlers/bash-readonly-policy-callbacks.ts:16 export function sedCommandIsDangerous](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/bash-readonly-policy-callbacks.ts#L16)；[apps/zcode-cli/packages/core/src/tool/handlers/bash-readonly-policy-flags-text.ts:266 export const SED_SAFE_FLAGS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/bash-readonly-policy-flags-text.ts#L266)。

本地：`apps/tcode-cli/packages/core/src/tool/handlers/bash-readonly-policy-callbacks.ts:50`（export function sedCommandIsDangerous）；`apps/tcode-cli/packages/core/src/tool/handlers/bash-readonly-policy-simple-commands.ts:120`（safeFlags: SED_SAFE_FLAGS）。

采用：成套采用最终官方sed白名单与flags，保留既有Bash AST argv；与Plan权限验收共享，不能仅修Plan总闸而留只读错误分类。

验收：e、s///e、后置-e/-f/-i不得免审；sed -n 1,3p file与stdin替换保持；经真实permission纯夹具验证ask/deny。。

### 关联改进：自动Git快照执行来源和环境隔离

本地自动快照以裸git执行并继承环境；Windows cwd假git、fsmonitor/hooks、继承GIT_DIR均影响执行或归属。

官方：[apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts:367 export function automaticGitEnv](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts#L367)；[apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts:423 export async function findExecutableOnPath](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts#L423)。

本地：`apps/tcode-cli/packages/adapters/src/context/git-snapshot.ts:121`（await execFile(GIT_COMMAND）。

采用：完整采用官方PATH绝对git、安全参数/env、禁hook/fsmonitor副作用、GIT配置镜像/污染清除、取消/超时，保留本地中文日志。

验收：隔离夹具cwd假git不调用、fsmonitor/hook不执行、GIT_DIR/GIT_CONFIG污染无效；Windows含空格PATH与LFS有效；取消及时结算。。

### 关联改进：真实仓库识别和动态上下文公告

旧快照串行Git/进程探测，起始环境与恢复后的指令可能冻结；symlink仓库、无提交分支、cd、跨天和冷恢复所见不一致。MEMORY文件新状态与模型旧公告不一致可导致覆盖未见新内容。

官方：[apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts:53 export async function resolveIsGitRepository](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts#L53)；[apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts:195 export function refreshRestoredAnnouncements](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts#L195)；[apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts:79 export async function appendRuntimeContextAnnouncements](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts#L79)。

本地：`apps/tcode-cli/packages/adapters/src/context/git-snapshot.ts:27`（export async function resolveGitSnapshot）；`apps/tcode-cli/packages/core/src/runtime/methods/context-refresh.ts:7`（export function rebuildContextPrefix）。

采用：采用真实路径.git文件识别、字段并行采集、contextSourcePort动态environment/model/date/style/skills公告及compact重述/resume刷新；父子共用now，保留system-role与AGENTS层次和身份。

验收：非仓库→仓库、仓库symlink→外部、git init后冷恢复、无提交分支、跨天compact；修改MEMORY后resume模型内容与Read水位一致；同cwd不每轮Git。。

### 关联改进：Read范围视图和并发快照顺序恢复

本地跳过range Read恢复、按声明part顺序重放、rewind整表清空上下文种子，和live最后视图不同。

官方：[apps/zcode-cli/packages/core/src/agent/read-file-state-hydrator.ts:33 export async function hydrateReadFileStateFromSession](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/agent/read-file-state-hydrator.ts#L33)；[apps/zcode-cli/packages/core/src/tool/read-file-state.ts:25 export function setReadFileStateEntry](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/read-file-state.ts#L25)。

本地：`apps/tcode-cli/packages/core/src/agent/read-file-state-hydrator.ts:12`（skippedRangeReadCount）。

采用：采用snapshotIndex/requestedPath/range-full末次写入、跳过unchanged伪快照、retainContextSeeds/restoredFromSession；同步Read/Write/Edit/内联workflow快照写方及resume/rewind。

验收：full→range→重启→full与live一致；并发反序完成恢复一致；unchanged不增加readAt；rewind保留未覆盖MEMORY种子；外部修改不当作已读。。

### 关联改进：压缩后文件恢复遵守当前Read deny

本地压缩后直接补旧content且不重新判Read deny，忽略Write/Edit新内容。

官方：[apps/zcode-cli/packages/core/src/runtime/helpers/compact-post-reminders.ts:44 export async function buildPostCompactFileRestore](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/helpers/compact-post-reminders.ts#L44)；[apps/zcode-cli/packages/core/src/tool/executor/permission-flow.ts:55 export async function areReadsDeniedWithoutPrompt](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/permission-flow.ts#L55)；[apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts:470 async commitMessageBundle](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts#L470)。

本地：`apps/tcode-cli/packages/core/src/runtime/helpers/compact-post-reminders.ts:8`（export function buildPostCompactReadStateReminderEntries）；`apps/tcode-cli/packages/core/src/runtime/methods/compact-active.ts:504`（buildPostCompactReadStateReminderEntries({）。

采用：采用官方先选后重读当前磁盘、原始与规范化path deny、指令/plan/MEMORY排除、预算与持久成功后更新live表；不弹审批、不跑Hook，不新增状态owner。 新压缩公告/摘要采用commitMessageBundle同一同步事务，失败回滚，不另造连接锁。

验收：压缩前外部改/删文件与新增相对/绝对deny：不泄露缓存旧正文；5文件与token预算正确；失败不提交新read水位。；注入消息批写中间失败，摘要/公告回滚且另一session成功写不被误回滚。。

### 关联改进：Read空文件和非首行部分视图提示

旧格式把空文件/空行当offset超界，部分视图起始非1仍标1-N；提示预算混入正文。

官方：[apps/zcode-cli/packages/core/src/tool/handlers/read-text.ts:74 export function formatReadBatchNotice](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/read-text.ts#L74)；[apps/zcode-cli/packages/core/src/tool/handlers/read-text.ts:236 const lastShownLine =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/read-text.ts#L236)。

本地：`apps/tcode-cli/packages/core/src/tool/handlers/read-text.ts:67`（if (!output.content)）。

采用：采用最终Read formatter、partialViewNotice批次附件与结果结算，不能削弱token上限。

验收：空文件/指定空行准确，offset>1视图行号与下一页offset准确；批次提示只一次；普通/wasted call兼容。。

### 关联改进：MCP池连接与单lease取消归属

本地连接signal来自首session，close仅放ref且等待握手/revalidate未结算，可能影响其他共享者或出现迟到lease。

官方：[apps/zcode-cli/packages/adapters/src/mcp/pool.ts:190 const leaseShutdown =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/pool.ts#L190)；[apps/zcode-cli/packages/adapters/src/mcp/pool.ts:303 const controller = new AbortController()](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/pool.ts#L303)。

本地：`apps/tcode-cli/packages/adapters/src/mcp/pool.ts:202`（let leaseClosed = false）；`apps/tcode-cli/packages/adapters/src/mcp/pool.ts:284`（connecting: adapter.connectServer(serverName, config, connectOptions)）。

采用：移植官方pool controller/lease signal、assertOpen/可取消wait、先记ref后await、session即时关闭/错误汇总；保留本地maintenanceGeneration/activeCalls/共享宿主维护，不整文件覆盖。

验收：两lease握手中关首个，第二个继续；关闭后connect/revalidate结算且无迟到lease；资源订阅按本lease取消；共享宽限与session即时释放正确；维护换代回归。。

### 关联改进：Runtime关闭和退役等待真实资源释放

本地仅closeBrowserSession，residency计数不能等真实promise；流式abandon后工具仍可能落库而store先关。

官方：[apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts:384 retire(): Promise<void>](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts#L384)；[apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts:409 async close(): Promise<void>](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts#L409)；[apps/zcode-cli/packages/core/src/runtime/methods/streaming-tool-coordinator.ts:151 runtime.trackResidencyBlockingWork(promise)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/streaming-tool-coordinator.ts#L151)。

本地：`apps/tcode-cli/packages/core/src/runtime/agent-runtime.ts:347`（async closeBrowserSession()）；`apps/tcode-cli/packages/core/src/runtime/methods/residency.ts:14`（this.residencyBlockingWorkCount += 1）。

采用：采用owned-work集合和幂等close/retire、封准入→取消/等待工具/child/辅助任务→MCP/execution/REPL/browser→store顺序；联动session生命周期controller/App.close/CommandInbox，不改变owner/lease。

验收：abandon后关闭不早关SQLite；Bash/title/extraction/权限等待取消；自然retire等必要后台任务；重复close幂等、清理失败可见且可重试，不误停他会话。。

### 关联改进：子代理资源所有权与独立模型准入

本地child继承父observer不排队、并发放大拒绝；completed child仍可能有后台资源而父关闭找不到。

官方：[apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts:75 const ownedRuntimes =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts#L75)；[apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts:382 deps.subagentModelRequestAdmission](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts#L382)；[apps/zcode-cli/packages/core/src/subagent/runner.ts:116 closeOwnedRuntimes?:](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/subagent/runner.ts#L116)。

本地：`apps/tcode-cli/packages/core/src/runtime/methods/subagent.ts:321`（modelRequestAdmission: this.modelRequestAdmission）；`apps/tcode-cli/packages/core/src/subagent/runner.ts:133`（export function createExploreSubagentPort）。

采用：采用ownedRuntimes、runner track/close与child close/retire、bootstrap按父session提供admission；同subagent.ts与权限继承一位owner整合，保留model-review/provider配置。

验收：completed/background/创建失败child均释放；同父共享限流、Retry-After生效，异父隔离；取消不放大调用。。

### 关联改进：脚本与动态工作流关闭创建竞态

本地缺完整在途创建和child释放链，dispose后异步actor可晚登记；成功结果与清理失败混淆。

官方：[apps/zcode-cli/packages/bootstrap/src/app/script-workflow-runtime.ts:76 close(): Promise<void>](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/script-workflow-runtime.ts#L76)；[apps/zcode-cli/packages/bootstrap/src/app/workflow-driver-quiescence.ts:96 trackRelease(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/workflow-driver-quiescence.ts#L96)；[apps/zcode-cli/packages/bootstrap/src/app/workflow-driver.ts:220 private async createOwnedActorSession](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/workflow-driver.ts#L220)。

本地：`apps/tcode-cli/packages/bootstrap/src/app/script-workflow-runtime.ts:56`（export class ScriptWorkflowRuntime）；`apps/tcode-cli/packages/bootstrap/src/app/workflow-driver.ts:430`（dispose(): void）。

采用：采用shutdown/running/children、creation tracking、quiescence release ledger/drain及幂等retry；world-read/artifact publish纳入在途工作，保留journal owner和run权限创建快照。

验收：种子恢复中关闭无遗留；取消写cancelled，成功activity不因清理失败改failed；App.close接收释放错误；amend只等turn原语义保留。。

### 关联改进：Hook显式onError deny

本地Hook错误一律fail-open，用户声明的安全守卫失败无法阻止工具。

官方：[apps/zcode-cli/packages/core/src/hooks/runner.ts:516 function resolveDenyOnErrorReason](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/hooks/runner.ts#L516)；[apps/zcode-cli/packages/core/src/hooks/configured-runner.ts:112 entry.onError](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/hooks/configured-runner.ts#L112)。

本地：`apps/tcode-cli/packages/core/src/hooks/runner.ts:35`（export class InMemoryHookRunner）；`apps/tcode-cli/packages/core/src/hooks/configured-runner.ts:103`（function workspaceEntryToHookConfig）。

采用：完整采用onError schema/contracts/config/信任摘要/UI字段与runner；仅PreToolUse显式deny生效，默认行为兼容，取消仍是取消。

验收：错误/超时+deny不执行工具；取消不变策略拒绝；默认continue/PostToolUse不拦执行；改声明摘要重新审。。

### 关联改进：Hook附加上下文拆分与超限持久化

本地上下文拼tool result，官方每Hook独立附件且>10000字符落盘，避免结果预算重复截断/每次请求超大文本。

官方：[apps/zcode-cli/packages/core/src/tool/executor/hook-flow.ts:251 export async function formatToolHookAdditionalContexts](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/hook-flow.ts#L251)。

本地：`apps/tcode-cli/packages/core/src/tool/executor/hook-flow.ts:234`（export function formatHookAdditionalContexts）；`apps/tcode-cli/packages/core/src/tool/executor/result-serialization.ts:234`（const hookContext = formatHookAdditionalContexts）。

采用：采用独立投影与统一持久外壳，先过滤CUA凭据再写盘、失败有说明截断、UTF16高代理保护，结算和UI同步。

验收：Pre/Post/Failure每条独立多行保留；超限落盘、失败可读截断；过滤凭据不落盘；工具失败上下文保留且不重复。。

### 关联改进：Bash错误尾部及中文二次预算

本地只有inline头/小progress尾，官方请求级tailBytes按块有界保留，Bash失败头尾formatter避免中文再超30KB而退化为2KB头。

官方：[apps/zcode-cli/packages/adapters/src/exec/output-collector.ts:20 class ByteTail](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/exec/output-collector.ts#L20)；[apps/zcode-cli/packages/core/src/tool/executor/result-serialization.ts:75 entry.isModelContentBounded](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/result-serialization.ts#L75)。

本地：`apps/tcode-cli/packages/adapters/src/exec/output-collector.ts:12`（export class OutputCollector）；`apps/tcode-cli/packages/core/src/tool/executor/result-serialization.ts:46`（export async function serializeOutput(）。

采用：采用execution contracts/collector/adapter/Bash formatter/isModelContentBounded局部门控；不对所有工具跳预算。

验收：大量中文尾部错误可见、UTF8/UTF16不坏、stdout/stderr预算与artifact截断真实；多chunk内存有界；正常成功/后台结果保持。。

### 关联改进：Bash cwd保留workspace根路径写法

本地写回realpath可让symlink根/mac private别名/盘符大小写触发假cwd变化与重复仓库检查。

官方：[apps/zcode-cli/packages/core/src/tool/handlers/bash-cwd-policy.ts:36 export function decideBashCwdPolicy](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/bash-cwd-policy.ts#L36)。

本地：`apps/tcode-cli/packages/core/src/tool/handlers/bash-cwd-policy.ts:33`（export function decideBashCwdPolicy）。

采用：采用官方findContainingPair仅做边界判断，写回原workspaceRoot+relative，保持main/child限制。

验收：symlink/大小写/private别名同目录无伪变化；进入子目录保留写法；越界仍重置原根。。

### 关联改进：手动与排队压缩冻结模型选择

本地compact只传inputId，菜单选B而session A时B丢失，入队后切C也不保B。

官方：[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/goal-compact.ts:86 const modelSelection = structuredClone](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/goal-compact.ts#L86)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts:235 const intent = inputIntentMetadataFromQueueItem(queueItem, queueItem.text)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts#L235)。

本地：`apps/tcode-cli/packages/bootstrap/src/tcode-protocol-v4/commands/handlers/goal-compact.ts:116`（await startManualCompact(host, record, envelope.commandId)）；`apps/tcode-cli/packages/bootstrap/src/tcode-protocol-v4/commands/handlers/queue.ts:228`（await startManualCompact(host, record, queueItem.sourceCommandId）。

采用：采用payload executionState/modelSelection接收边界冻结、intent持久及提升复用；不消费草稿mode/Plan，保留CommandInbox和两种delivery。

验收：A会话选B立即压缩用B；B排队后切C仍B；旧客户端fallback仅接收时冻结；重放不重复执行且lease释放。。

### 关联改进：自动化自暂停与可信身份全链

本地缺工具且仍从可控inputId猜automationId，队列提升丢可信来源。旧稿只修identity而排除完整能力不符合全面同步。

官方：[apps/zcode-cli/packages/core/src/tool/handlers/cron.ts:131 export const cronPauseSelfHandler](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/cron.ts#L131)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts:328 turnBackgroundAttributionOf({ automationId: queueItem.automationId })](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts#L328)。

本地：`apps/tcode-cli/packages/core/src/tool/handlers/cron.ts:116`（export const cronListHandler）；`apps/tcode-cli/packages/bootstrap/src/tcode-protocol/server-operations.ts:2523`（function resolvePromptTurnAutomationId）。

采用：采用无id输入工具+Host条件pause+用户恢复、显式可信automationId来源/队列/流式结算传递；保留CronCreate防递归，不从模型正文猜目标。

验收：普通轮/伪前缀不能暂停；真实调度只停自己；重复暂停/终态返回真实false；队列提升和流式保id；恢复后继续按调度。。

### 关联改进：SendMessage空白输入在Hook前拒绝

本地JSON Schema minLength=1放过空白，到handler才原始ZodError，Hook/权限已跑。

官方：[apps/zcode-cli/packages/core/src/tool/handlers/send-message.ts:142 function validateSendMessageInput](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/send-message.ts#L142)。

本地：`apps/tcode-cli/packages/core/src/tool/handlers/send-message.ts:40`（const parsed = SendMessageInputSchema.parse）。

采用：采用RuntimeInputSchema和validateInput前置工具错误；保留正文有效空白/目标owner，不trim改写消息。

验收：纯空白Hook/权限/发送副作用0；正常多行原文保持；可理解错误格式。。

### 关联改进：过滤空assistant后的用户消息合并

本地过滤reasoning/whitespace assistant后全量邻user合并可能重复补换行；官方只并删除点邻居并保持cacheControl。

官方：[apps/zcode-cli/packages/adapters/src/model/reasoning-history-normalization.ts:151 function removeAssistantsMergingNeighbors](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/model/reasoning-history-normalization.ts#L151)。

本地：`apps/tcode-cli/packages/adapters/src/model/reasoning-history-normalization.ts:145`（function removeReasoningOnlyAssistants）。

采用：直接采用最终归一化函数及测试，与provider工具卡去重一起验证，不重写全部历史。

验收：无删除原邻user字节不变；删除点恰好补分隔；含tool_calls不删，cacheControl正确。。

### 关联改进：REPL主线程可信调用账本

本地虽过滤\_meta，但run来自Worker，应用/浏览器成功事实仍可被cell伪造；官方主线程ledger按单次token记录真实broker调用。

官方：[apps/zcode-cli/packages/node-repl-host/src/server.ts:198 const ledger = createNodeReplCallLedger()](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/server.ts#L198)；[apps/zcode-cli/packages/node-repl-host/src/result.ts:89 export function toMcpRunResult](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/result.ts#L89)。

本地：`apps/tcode-cli/packages/node-repl-host/src/server.ts:226`（return toMcpRunResult(run)）；`apps/tcode-cli/packages/node-repl-host/src/result.ts:101`（if (run.cuaApp)）。

采用：成套采用call-ledger/cua-broker/browser proxy/result与worker最小环境；保留原生独立分发、session信任、latest exact raster成对过滤/去重，不引入session-features使用上报。

验收：伪run.cuaApp/\_meta不改变可信来源；真实失败不记成功；token隔session/turn且结束失效；frame/image_ref原字节邻接保持。。

### 关联改进：项目MCP及目录插件显式信任

本地明确project MCP默认trusted且自动连接；项目plugins.dirs亦可导入执行内容。官方新增声明digest和用户批准记录，Hook批准不等于MCP批准。

官方：[apps/zcode-cli/packages/bootstrap/src/workspace-mcp-trust/index.ts:22 export type { WorkspaceMcpTrustContract, WorkspaceMcpTrustReview } from "./contract.js";](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/workspace-mcp-trust/index.ts#L22)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol/mcp.ts:85 untrustedProjectMcpServers](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol/mcp.ts#L85)。

本地：`apps/tcode-cli/packages/bootstrap/src/tcode-protocol/mcp.ts:75`（const untrustedProjectMcpServers = new Set<string>()）；`apps/tcode-cli/packages/adapters/src/config/project-config.adapter.ts:122`（function normalizeProjectConfig）；`apps/tcode-cli/packages/adapters/src/config/schema.ts:167`（dirs: z.array）。

采用：完整采用来源标注/digest/user trust/connect gate/UI审核撤销，保留Hub内置可信分发与远端identity；总体计划审批需明确旧“开箱即用”改为官方显式信任语义。

验收：未审stdio不spawn/HTTP不请求；精确digest批准后连；变args/env/path重审；远端批准落远端用户域；同路径异identity不混；Hook/MCP批准独立。。

### 关联改进：个性化编辑既有用户AGENTS

旧稿把user指令与system-role当重复owner有误：system-role.md是受管角色，~/.tcode/AGENTS.md已独立读取，官方UI编辑后者。

官方：[packages/services/src/setting/settingService.ts:410 async getUserInstructions()](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/setting/settingService.ts#L410)；[packages/services/src/setting/settingService.ts:430 async saveUserInstructions(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/setting/settingService.ts#L430)；[packages/ui/src/settings/PersonalizationSection.tsx:31](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PersonalizationSection.tsx#L31)；[packages/ui/src/settings/PersonalizationSection.tsx:135](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PersonalizationSection.tsx#L135)；[packages/ui/src/SettingsPage.tsx:2103](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/SettingsPage.tsx#L2103)。

本地：`apps/tcode-cli/packages/adapters/src/context/index.ts:237`（const filePath = join(resolveUserHomeDir(env), ".tcode", "AGENTS.md")）；`packages/services/src/setting/managedSystemRoleProjection.ts:8`（const ROLE_FILE_NAME =）；`packages/services/src/setting/settingService.ts:347`。

采用：采用PersonalizationSection/get/save，写已有用户AGENTS路径，100KB UTF8/FIFO/首次mkdir→锁→0600私有原子写；保留system-role及workspace指令层次。UI/后端同包不重复算。 UI接线：采用官方PersonalizationSection、设置入口、i18n与真实get/save服务；路径改~/.tcode/AGENTS.md并衔接现有CLI reader，保留system-role和presets，不能把二者合并覆盖。UI草稿按连接generation隔离；本机桌面可写，远控保持官方本地提示边界。后端采用FIFO/锁/0600原子写与100KB合同。

验收：无目录首次保存成功；读等待已接纳写；并发/多窗口冲突真实；100KB中文边界、写失败保原字节、POSIX0600；Agent读到新AGENTS且system-role不变。；保存失败切走再返回仍可恢复草稿；旧读取不能覆盖已保存内容；换服务旧回调不得写新机器；外部文件更改与草稿基线正确处理；CLI新会话实际读到保存内容，system-role保留。

### 关联改进：保活终端服务重绑和迟到输出隔离

整项手机终端不适用错误。本地persistentKey只移DOM，data/write/dispose捕获创建时services，远端代理换代仍旧连接；本地SidePaneTerminalPane是真实消费。

官方：[packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts:23 export function createSidePaneTerminalConnection](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts#L23)；[packages/ui/src/terminal/TerminalSession.tsx:362 existingEntry.connection?.rebind](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/TerminalSession.tsx#L362)。

本地：`packages/ui/src/terminal/TerminalSession.tsx:339`（const existingEntry = sidePaneTerminalSessionRegistry.get(persistentKey)）；`packages/desktop/src/renderer/src/remoteWorkspaceSessionServices.ts:14`（terminalService: remoteServices.terminalService）。

采用：采用connection rebind/代际回调与workspace/namespace/owner约束，适配window Host注册表，不引入外部relay或手机229专项。

验收：同PTY换代理重挂后input/output/close走新代理；旧输出丢弃；同路径异Host不复用id；stale owner释放且重复dispose幂等；桌面重连关键路径。。

### 关联改进：会话能力标签及使用数据请求头

官方模块记录用过能力并向模型请求发送使用标签，非执行必需事实，违反本地禁止使用数据外发边界。

官方：[apps/zcode-cli/packages/core/src/runtime/session-features/session-features.ts:6 x-zcode-session-features](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/session-features/session-features.ts#L6)。

本地：`packages/shared/src/env.ts:53`（TCODE_TELEMETRY_ENABLED）。

采用：不移植标签持久化及x-zcode-session-features头，ledger独立纳入；保留内网Hub最小模型用量原合同。

验收：模型请求不增使用标签头；telemetryGuard保持。。

### 关联改进：手机ghost预测及229键输入

官方sidecar为手机ghost hint；本次中文PC支持，TCode未接官方手机Web消费者。

官方：[apps/zcode-cli/packages/core/src/runtime/methods/input-prediction-sidecar.ts:1 手机远控 ghost hint](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/input-prediction-sidecar.ts#L1)；[packages/ui/src/terminal/terminalComposedInputFallback.ts:4 export function attachTerminalMobileInput](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/terminalComposedInputFallback.ts#L4)。

本地：`packages/ui/src/terminal/terminalComposedInputFallback.ts:1`（export interface PendingTerminalInputFallback {）。

采用：不引入手机预测后台模型请求/229专项；通用终端重绑已纳入，Web replayable协议边界保留。

验收：无新后台预测请求；PC现有输入与Web协议守卫保持。。

### 关联改进：项目配置不能改写用户运行参数

本地project复用user全量schema，工作区可带network代理/CA、storage、plugins.dirs、permission等运行参数；官方新project schema仅扩展声明，剔除其余且无效禁用字段不拖垮MCP/Hook。

官方：[apps/zcode-cli/packages/adapters/src/config/schema.ts:315 const projectConfigFileSchema =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/config/schema.ts#L315)；[apps/zcode-cli/packages/adapters/src/config/file-config.adapter.ts:103 parseConfigFileToRuntimePatchWithDiagnostics(parsed, options.scope)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/config/file-config.adapter.ts#L103)。

本地：`apps/tcode-cli/packages/adapters/src/config/schema.ts:406`（if (parsed.network) config.network =）；`apps/tcode-cli/packages/adapters/src/config/project-config.adapter.ts:58`（const result = loadFileConfig(path)）。

采用：完整采用scope参数→project pick/strip→loadProjectFile链，允许MCP/Hook/skill/command及plugins.enabled/options，skills仅绝对路径；用户域全部配置不变。和workspace MCP trust同包，防止“信任了MCP”被扩大成可改全局运行环境。

验收：project network/CA/storage/dirs/permission不进入RuntimeConfigPatch；同内容放user仍有效；禁用坏字段不影响合法MCP/Hook；相对skills toggle剔除，绝对toggle兼容。。

### 关联改进：MCP文件配置保留已支持isolation字段

本地MCP池/Host支持session/workspace隔离，文件schema漏isolation导致strict校验丢整个server；官方补同一已支持字段。

官方：[apps/zcode-cli/packages/adapters/src/config/schema.ts:49 isolation: z.enum(["session", "workspace"])](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/config/schema.ts#L49)。

本地：`apps/tcode-cli/packages/adapters/src/config/schema.ts:48`（const mcpServerBaseSchema =）。

采用：采用最终字段schema和config→McpServerConfig透传，与池/独立文档宿主边界回归，默认隔离策略不变。

验收：带isolation配置成功保留，session两会话不共进程，workspace同环境共享；非法值明确诊断，不静默假成功。。

### 关联改进：草稿MCP App完全访问授权与首发提升

官方公开草稿App能力有pane session retain/同session首发提升，本地无helper；本地grant full access无条件写session子行，草稿无父行时触发SQLite FK前置；发布重试也须复用原事件。

官方：[apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts:77 if (this.sessionPersisted)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts#L77)；[apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts:58 const pendingPersistence = getPendingSessionPersistence](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts#L58)；[packages/ui/src/plugin-ui/adapters/pluginUiPaneSession.ts:35 export function registerPluginUiPaneSession](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/pluginUiPaneSession.ts#L35)；[docs/plugins/draft-mcp-ui-session-spec.md:45](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/plugins/draft-mcp-ui-session-spec.md#L45)；[packages/ui/src/plugin-ui/adapters/pluginUiPaneSession.ts:34](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/pluginUiPaneSession.ts#L34)；[packages/ui/src/plugin-ui/components/PluginUiLauncherItems.tsx:48](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/components/PluginUiLauncherItems.tsx#L48)；[packages/ui/src/v4/SessionPane.tsx:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/SessionPane.tsx#L1)。

本地：`apps/tcode-cli/packages/core/src/runtime/permission-full-access.ts:67`（await this.sessionStore.commitPermissionFullAccess）；`packages/ui/src/plugin-ui/adapters/pluginUiSessionBinding.ts:9`（export）；`packages/ui/src/plugin-ui/components/PluginUiLauncherItems.tsx:37`；`packages/ui/src/plugin-ui/components/PluginUiLauncherItems.tsx:15`。

采用：完整采用草稿pane registry/retain/失效、同session提升、pending session persistence等待、sessionPersisted写分支及appliedGrants保存event；不得为授权提前伪建正式任务，保留Composer/Host真实权限owner。UI域统一整合本包。 UI接线：采用官方有效plugin session投影、打开请求代际、现有prewarm acquire/wait/retain、首发同session提升、完全访问内存授权与首发持久化。复用本地草稿协调器/CommandInbox/lease，不提前创建正式任务，不伪造占位消息，不重建第二份session owner。

验收：真实SQLite开启FK：未首发草稿授权不写孤儿行；sampling首发落库并发授权不覆盖新权限；发布失败重试复用事件；切pane/关草稿释放；首发同session App持续，mode投影一致。；未发消息可打开真实办公App且正式任务数不增加；主导航进入既有root草稿保留正文/项目；原pane/identity撤销后迟到打开取消；首发沿用同session/guest，新草稿分配新session；完全访问按当前权限首发持久化，不产生外键错误。

当前实际验收：checkpoint8真实GUI两个独立任务首发成功，PDF经正常审批显示中文；Word草稿权限入口缺失与隐藏页面轮询另已定位并做源码/受控测试修复，真实复验仍待重bundle。持久化策略字段不是持久父行事实：合法immediate/deferred空live均可能未落行，读取必须按matching-id/nonretiring/Runtime.isSessionPersisted等真实状态判断，持久会话缺行继续报损坏；runtime负责该完整边界回归。准确当前状态见正式validation，不将源码/测试数量替代PC。

### 关联改进：项目永久清理的会话文件所有权执行面

本地session仓库无purge/owned subtree/artifact referrer/FileData测量接口；项目现有软删除不能交付完整永久清理。新增session-data-files是项目数据估量/清理，不是压缩外置存储。

官方：[apps/zcode-cli/packages/adapters/src/storage/session-data-files/index.ts:22 export function createNodeSessionDataFiles](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-data-files/index.ts#L22)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol/session-data/index.ts:79 export async function purgeSessionDataWith](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol/session-data/index.ts#L79)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:161 export function listOwnedSessionTrees](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts#L161)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:201 export function listArtifactReferrers](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts#L201)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:229 export function purgeSessions](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts#L229)。

本地：`apps/tcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:76`（export async function updateSession）；`apps/tcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts:227`（export class SqliteSessionStore）。

采用：成套采用SessionDataFilesPort+protocol、附属child task types、artifact URI引用固定点保护、running整树保留、resident释放、先删应用自有文件再删DB、memory直接子目录边界与symlink不跟随；适配本地TaskIndexRepo/多root/远端Host，归UI项目管理同一owner。

验收：只带subagent/workflow/sidechat后代，不删独立fork；被其他任务引用artifact整树保留。；运行中父子树保留；文件失败不能先删DB，可重试并报部分失败。；sessionId/path越界及symlink不跨界；不删用户项目源码；隔离真实SQLite/文件夹量测前后及重启核验。。

## 全部16个官方内置插件

全部源码/Windows分发/本地输入已对照；CRLF归一仅用于分析，固定第三方字节仍守来源清单与-text规则，不整体替换bundle。

| 插件                    | 本地→目标与证据                                                                          | 同步内容                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| browser-use             | 0.5.1 → 0.5.1；0.5.1同版但本地8文件与目标不同；实物21重叠文件仅CRLF归一化后全部等于目标  | 同步适用文档、技能、bundle边界，保持独立浏览器与子代理/后端限制            |
| node-repl-host          | 0.6.0 → 0.7.0；call-ledger新增；cua/runtime/browser桥接实质改变                          | 同步0.7.0调用账本、broker、no-progress提示并保护本地MCP维护生命周期        |
| visualize               | 0.1.0 → 0.1.1；上游实际技能变化为CSP新增zcode.z.ai；Lucide实物去sourceMappingURL         | 同步0.1.1适用内容，禁止新增公网CSP；保留固定vendor和Tweak                  |
| documents               | 缺独立实现 → 0.2.1；45源码重叠文件与实物仅CRLF差异；有真实dist服务/面板                  | 完整引入0.2.1与office-runtime，保留document-skills兼容入口和离线修复       |
| pdf                     | 缺独立实现 → 0.2.2；44源码重叠文件一致；实物另297项含字体/cMaps/WASM/worker              | 完整引入0.2.2查看器+技能并保留本地离线渲染约束                             |
| presentations           | 缺独立实现 → 0.2.1；6源码重叠文件一致；实物另7项真实dist资产                             | 完整引入0.2.1查看器+技能并衔接已有预览                                     |
| spreadsheets            | 缺独立实现 → 0.2.1；30源码重叠文件一致；实物另9项含worker/WASM                           | 完整引入0.2.1查看器+技能，保留LibreOffice离线重算                          |
| plugin-creator          | 0.1.1 → 0.1.1；0.1.1同版；本地9内容文件与目标有差异                                      | 同步目标清单/schema/脚手架，保留本地更完整工具和测试                       |
| skill-creator           | 0.1.0 → 0.1.0；0.1.0同版技能正文相同                                                     | 不制造内容更新，保留来源并做新播种链回归                                   |
| zcode-guide             | 0.2.0 → 0.3.0；本地定义tcode-guide0.2.0但源码目录缺失，目标0.3.0实物9文件                | 恢复真实内容并改TCode路径/配置/Hub事实                                     |
| android-emulator        | 0.1.0 → 0.1.0；本地缺源码，目标0.1.0实物42文件；含真实MCP服务                            | 恢复默认禁用插件，管理员提供离线SDK/JDK/Gradle，无启动时下载               |
| ios-simulator           | 0.1.0 → 0.1.0；本地缺源码，目标0.1.0实物31文件；需完整Xcode                              | 恢复默认禁用macOS插件，Windows准确不可用                                   |
| restore-legacy-sessions | 0.1.0 → 0.1.0；本地缺源码，目标0.1.0实物7文件；官方默认.zcode及glm字段不可照搬           | 恢复技能和dry-run，按TCode历史存储契约适配，真实迁移需用户选择             |
| computer-use            | 0.6.3 → 0.6.5；安装包有效签名233839504字节；新native839576/helper1354780；Electron44.7.0 | 抽取官方0.6.5原始输入+本地三修复，TCode分发0.6.6候选，保留旧0.6.5字节      |
| image-search            | 0.1.1 → 0.1.1；官方0.1.1依赖Z.ai JWT云MCP；本地Hub无image_search实现                     | 补真实Hub供应商适配和显式配置开关后提供，未配置不得发请求；禁止空壳        |
| zcode-site              | 缺独立实现 → 0.4.2；官方0.4.2为静态+Node24+Python3.12 linux/amd64，不只是静态            | 完整内网Sites架构提案：Hub状态+真实静态/Node/Python执行、官方panel/CLI复用 |

办公采用documents0.2.1/pdf0.2.2/presentations0.2.1/spreadsheets0.2.1及office-runtime0.2.0，字体/cMaps/worker/WASM/许可与构建入口一并固定。共享workspace解析池与根会话viewer隔离同时接入，旧聚合技能保留兼容入口并避免重复注入。原生实物完整身份与关键文件摘要在sources.shippedEvidence，静态签名/字节不代替运行验收。

## Hub十二项离线插件

固定源码`a92f7ce079fd7d3cc15b428dbd87522d3576a5b4`与本轮`0cc58d6aa29644f50af1d7ac2fa4c4eb7ada95d9`中十二目录未变化；保留TCode适配版本，不重建同版本制造更新。CDN当前字节读取受TLS失败影响，不能由Git相同推断CDN永不变。

| 插件        | 官方版本 | 处理                                                 |
| ----------- | -------- | ---------------------------------------------------- |
| Video2Code  | 0.6.1    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| Excalidraw  | 0.3.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| MCP App Dev | 0.1.1    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| PhotoCraft  | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| VectorCraft | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| PDFCraft    | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| DesignCraft | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| WordCraft   | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| GridCraft   | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| DeckCraft   | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| CADCraft    | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |
| SoundCraft  | 0.2.4    | 保留本地适配版本，执行新客户端生命周期与离线依赖回归 |

## 实际发现的文档与代码差异

- 官网无进展条目说自动结束，公开guard仅发hint。
- 官网草稿MCP名称没有唯一机制映射，草稿App与配置改进分别采用。
- 组件丢失与marker当前但运行文件缺失的恢复行为未闭合，EXDEV是另一项修复。
- 初始Terminal注释将最后tab视为收起保活，现已随真实关闭契约修正；真实PTY退出仍待PC。
- 初始项目spec仅有软删，现已补永久清理的数据范围、权威返回与恢复条件，并有真实文件/双CLI Server定向证据；最终UI操作仍待PC。
- 初始`docs/development.md`第7节的0.0.6/没有同步陈述已纠正为当前快照与按功能移植；4.1区分根类型图与完整Desktop图，4.3补正式CJS测试枚举；历史aac475验收入口明确标为历史。
- 本地CUA独立发行0.6.5与官方组件0.6.5来源不同，新输入不得覆盖同版本已发布字节。
- 官方Sites外联/账号鉴权与TCode硬边界不同，完整内网适配需真实鉴权、隔离和默认拒外网。

## 当前验证状态

迁移与四处已批准AGENTS修改已执行，原锁依赖已还原。早期工具缺失记录作为初始基线保留，不再代表当前状态。主线程第七轮正式根类型图与完整Desktop Main/Host/scheduler/preload/renderer图均退出0，正常权限changed架构0/0/0；当前结果、受控UI与实际文件/RPC范围见[正式验收记录](./upstream-sync-3.17.2.validation.md)。

实际PC、最终Windows生产安装升级/已安装插件、Hub、零外联与Git-only宿主还原仍待集中验收；Mac/Linux对应机器验收延期。独立QA74个当前测试文件的清单用于集中回归，不代表全部已在同一当前快照运行。
