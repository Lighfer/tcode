**ZCode 3.15.1 变更分析与 TCode 同步计划**

本报告保留完整变更分析。根据项目所有者的最新选择，本轮范围扩展为全部 11 项优先修复、原方案中的四项新能力，以及可选表中除 Superpowers / 模拟器、手机远控 / Android、Server 直连之外的七项能力。官方账号、套餐加速、营销、闲时任务与遥测继续裁剪；浏览器采用“本次运行期间允许”，文档内容升级但继续保留一个插件。

**范围已获批准并已实施，最新运行证据与边界见 [同步记录](./upstream-sync-aac475.md)。原分析中的基线数字对应分析当时，不表示当前工作区文件数量。**

**提交范围与比较基线**

| 项目           | 已核对的事实                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 指定提交       | [aac4755666d09fdcd70272fcf063c077a639015f](https://github.com/zai-org/ZCode/commit/aac4755666d09fdcd70272fcf063c077a639015f) |
| 提交时间       | 2026 年 10 月 10 日 18:59:29，UTC+8；作者时间为当日 18:57:01                                                                 |
| 直接父提交     | 29628c9acdb81b703bbd4080c207a0e7ce5e276e，版本 3.14.3                                                                        |
| 新版本及主题   | 3.15.1；提交主题为 feat: update to v3.15.1，说明提到 UI plugins、inline Gen UI、桌面及远程能力和回归覆盖                     |
| 最新性         | 2026 年 10 月 12 日只读查询 ZCode 的 HEAD 与 main，均指向指定提交；这是查询时的远端状态                                      |
| 差异规模       | Git 识别重命名后为 11,736 个文件，新增 1,942,918 行、删除 25,090 行；状态为新增 9,835、修改 1,885、删除 15、重命名 1         |
| TCode 提交基线 | main 的 HEAD 为 3d9d933fb465064671bf8afee847b201107f686a；只读查询远端 main 与之相同                                         |
| TCode 工作区   | 清单版本为 0.0.11，已有 73 项未提交或未跟踪改动；比较对象包含这些现有代码                                                    |
| 重叠改动       | 对全部上游路径做品牌映射后，与本地改动重叠 34 项，集中在 MCP、插件、Agent、Local Host 装配、电脑控制和清单                   |
| 工具链         | mise.toml 指定 Node 24.14.0、pnpm 10.33.2；当前根和上游桌面清单均使用 Electron 41.0.3，本提交不要求升级 Electron             |
| 架构基线       | 使用指定工具链执行 architecture:check --changed，违规 0、存量 0、新增 0；主要目标模块的受控上下文已读取                      |

父提交到目标提交包含大量历史测试、设计文档和资源的补入，不能把所有新增行解释为这两周新写的产品代码。关闭重命名识别的逐路径清单有 11,737 项，其中测试与夹具相关路径 6,086 项、docs 文档 2,234 项；这两个数是文件路径数，不是测试用例数。完整内容保存在独立分析目录，未运行上游应用或其下载脚本。

对其中 2,576 个源码、脚本和清单路径进行了品牌、换行、TypeScript 语法树和本地文件比较，得到以下初筛结果：

| 初筛类别                                 | 数量 | 应如何使用                                                                   |
| ---------------------------------------- | ---: | ---------------------------------------------------------------------------- |
| 上游新路径且本地没有                     |  880 | 包含新能力、辅助代码和开发设施，需先归类再选择                               |
| 本地与上游父版本结构等价，目标版本有变化 |  724 | 文件层面的适配冲突较少；仍需检查依赖和产品规则                               |
| 本地与上游目标均有结构差异               |  265 | 必须三方比较，不能覆盖本地文件                                               |
| 上游旧路径在本地不存在                   |  118 | 大量属于账号、套餐、Bots、闲时任务等主动裁剪内容；缺失不能自动解释为需要恢复 |
| 仅改变 export 可见性                     |  530 | 本身不代表新用户功能；仅引入选定功能或测试确实需要的公开符号                 |
| 本地与目标语法结构等价                   |   47 | 不需要为了格式重写                                                           |
| 上游仅有格式等价变化，本地另有修改       |    2 | 保留本地实现                                                                 |
| 上游删除、本地仍存在                     |    8 | 单独确认删除理由和依赖，不自动删文件                                         |
| 上游删除、本地已不存在                   |    2 | 无需同步                                                                     |

该比较是范围初筛，未证明运行等价，也不是最终待修改文件数量。brand 映射只用于分析；实施时不会全局替换历史配置标识、供应商协议或来源声明。

**优先同步的修复与稳定性改进**

| 变更                       | 上游具体内容                                                                                                                         | TCode 判断                                                                                     | 难度与同步方法                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 内置浏览器权限管理         | 为请求、检查、设备和屏幕共享建立权限处理；增加确认气泡、设备及共享源选择、站点权限页、持久设置与清数据联动                           | 最高优先。当前内置浏览器链路没有对应请求、检查和设备处理器；已有录屏处理器不属于这个浏览器分区 | 高。复用上游策略、持久适配器、平台契约和 UI；仅挂到现有内置浏览器 partition，保持电脑控制与录屏边界；记录本地权限结果，不增加上报     |
| HTTP 和代理异常处理        | 统一读取 Node IncomingMessage；204、205、304 等不附正文；无法转成 Web Response 的状态以单次请求失败收口，避免回调抛错终止 Agent      | 应同步。当前代码仍存在上游改造前的 Response 构造路径                                           | 低至中。复用 incoming-response 与两个调用点，保留现有代理、证书、取消和外联政策；用回环服务覆盖 999、无正文状态、异常头和中途断开     |
| 工具结果结算与恢复         | 在异步保存前整批提交真实工具结果到模型历史，集中完成 ToolPart、事件、恢复锚点和错误模型内容保存                                      | 应同步通用部分。避免已执行工具在取消、保存失败或冷恢复后留下 pending 或缺失结果                | 高。复用 settlement helper 和既有 TurnMachine 接口；不整体引入套餐加速专用 fallback；测试保存中断、取消、流式恢复和重启后的历史一致性 |
| 多媒体工具结果保存         | 将图片、视频和文件型结果写入会话 artifact，保存文本与媒体原始顺序，冷恢复重新取得 provider 可用内容                                  | 应同步，并保持 TCode 已有模型图片限制                                                          | 中至高。复用媒体 projection、artifact 和 hydration；不能用文字摘要替代真实媒体；验证实时、冷读、fork、重试、模型协议及损坏数据        |
| 输入队列和重试一致性       | 提取统一 input admission；held 队列确认携带预期条目，过期确认拒绝；编辑和重试复用 canonical intent；改进 transcript hydration 与投影 | 应同步通用部分，保留 CommandInbox 唯一准入                                                     | 高。按契约、运行时、投影、UI 的顺序移植，排除 highspeed 和群聊分支；同时测试桌面 continuous 与 Web replayable                         |
| 快速切模型及发送顺序       | 配置命令与发送共享顺序屏障；尚未发出的同类配置合并，发送前封住配置槽，后续选择排在发送之后                                           | 应同步适用的调度原语，不能覆盖 TCode 已冻结 Submission 的规则                                  | 中。复用 configCommandBarrier 与 scheduler；对照现有 composerModelSubmission.spec，保持运行中不改当前回合模型，旧值不能回填最新草稿   |
| 文件变更与差异摘要         | 增加按轮文件快照读取和 file change tracking，文件行接回真实 before/after；概要默认折叠，改进展开与回滚关联                           | 应同步。与 TCode 现有会话和文件回滚路径结合                                                    | 中至高。复用已有持久化入口和上游投影，避免 UI 保存第二份变更真相；测试同文件多轮、删除及重命名、历史恢复和回滚预览                    |
| 会话分享中的工具图片       | 将内嵌工具图片转成既有 artifact；预检与发布使用确定性转换，复核 base64、MIME、大小和能力清单                                         | 应同步客户端转换，服务端继续使用 Hub                                                           | 中。保持现有 Hub URL、公开无登录契约和错误提示；接口需要扩展时先改 hub.spec 与 ClientContract 测试，禁止复制官方 JWT 认证             |
| 已有远程同步可靠性         | 调整 MCP 与设置同步、文件监听、路径与身份定位、错误与取消处理                                                                        | 同步现有 SSH、WSL、Docker 链路中的通用修复                                                     | 中至高。按函数和契约移植，保持窗口连接注册表、identity、remoteSessionId、owner/lease 与 stale run 判断；不复制账号装配或另建远程 Host |
| UI 布局与可读性            | 分享链接按钮不再提前占宽；变更概要折叠；错误横幅、输入行高、长路径、timeline 高度缓存与滚动锚点等改进                                | 选择性同步，价值明确                                                                           | 中。复用对应组件和纯布局函数；保留 TCode 首页、Hub 入口、主题和字号规范，不覆盖巨大的 WorkspaceShellLayout、SessionPane 或整份 styles |
| Windows 和离线打包通用修复 | 归档、路径、原生资源、随包文件检查、服务端部署与测试环境兼容改进                                                                     | 同步选定功能必须依赖的修复；其他部署行为逐项确认                                               | 中。保留 TCode 的离线构建与 Hub 更新源，使用现有缓存与离线资产；不接回 download-glm、官方 CDN 或新的自动下载路径                      |

浏览器权限差距来自当前源码检查。Electron 官方文档说明，没有自定义处理器时会自动批准权限请求，完整权限处理还需要 request 与 check 两个处理器；这支持将该项列为最高优先。当前没有在真实设备上复现敏感权限读取，后续验收应分别给出源码、页面行为和设备证据。[Electron 安全说明](https://www.electronjs.org/docs/latest/tutorial/security#5-handle-session-permission-requests-from-remote-content)，[Session 权限 API](https://www.electronjs.org/docs/latest/api/session#sessetpermissionrequesthandlerhandler)。

关键上游入口：[浏览器权限策略](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/desktop/src/main/embeddedBrowserPermissionPolicy.ts)、[HTTP 响应适配](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/adapters/src/network/incoming-response.ts)、[工具结果结算](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/core/src/runtime/methods/tool-result-settlement.ts)、[输入准入](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/input-admission.ts)、[配置命令屏障](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/ui/src/v4/configCommandBarrier.ts)。

**建议纳入本轮的新能力**

这四项继续列入新版待批准计划。

| 能力                     | 上游实现与用户价值                                                                                                                                                            | 难度             | 复用范围与适配边界                                                                                                                                                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 结构化 ApplyPatch        | 新增补丁解析、匹配与工具 handler，支持新增、更新、删除和移动；沿 FileSystemPort 保留编码、换行、版本检查和权限流程                                                            | 中               | 直接移植 contracts、parser、apply 与 handler 及其依赖，登记既有工具目录；测试 UTF-8、GBK、GB18030、CRLF、失败校验与并发变更。上游先校验再逐文件写入，不应宣称跨文件事务回滚                                                     |
| 工作流增强               | 运行中的脚本可在 hole 处等待主 Agent 补代码；FillWorkflowHole 同 run 串行；有效脚本与 journal 更新后继续执行，恢复重放使用同一代码；并扩展 actor 模型、并发控制、进度和查询面 | 高               | 复用 analysis/lowering、engine、run service、工具契约与 UI；先移植公共类型，再移植引擎、存储及服务，最后接工具和卡片。保持 journal 唯一运行事实，不在 UI 或 Main 存第二份工作流状态                                             |
| MCP 插件交互页面         | 工具可返回 UI 资源，插件可提供侧栏 surface；支持资源读取与订阅、页面工具与 sampling，经 Agent 权限体系执行；窗口统一管理页面与容量                                            | 很高             | 复用 mcp-apps、mcp-ui、plugin-ui-bridge、pluginSandbox 和 plugin-ui 五个模块及官方 ext-apps 2.0.0 接线。沿用实例 runtimeId/generation/token 和归属验证；移除官方账号业务装配，保留失效检查；与现有 MCP 池和电脑控制维护协议合并 |
| 离线 Gen UI 与 Visualize | Agent 生成 HTML 片段，在聊天中显示并可展开、保存交互状态、复制图像和提交后续消息；支持多种 visualize 标记；随包提供 CSS、控件与固定 JS 库                                     | 高，依赖页面沙箱 | 复用 gen-ui 协议、服务、UI 和 visualize 插件；读取由执行 Host 限定到受控输出根，状态由本机 Host 按 identity/session 保存。页面状态变化不自动开新回合，后续消息使用现有准入入口                                                  |

Gen UI 的离线资源包含 Floating UI、Lucide 与 D3 的固定版本和哈希。Visualize 自有资源许可为 Apache-2.0，vendor 文件保留各自 MIT 或 ISC 文本。复制后必须校验 runtime-manifest、vendor manifest、构建拷贝、CLI/远端分发和 seed 所引用的同一份字节。固定 CDN script URL 已有映射到随包资源的机制，缺失资源必须失败，不回退互联网。[沙箱契约](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/desktop/src/main/pluginSandbox/CONTRACT.md)，[Visualize 许可](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/visualize-plugin/skills/visualize/LICENSE.md)。

MCP 页面与 Gen UI 的边界不同。本轮已实现默认关闭的页面额外联网设置，用户明确配置允许源并同时满足页面 CSP 后，可使用内网 HTTP/WS 和 HTTPS/WSS；保存、关闭及清理会撤销旧页面。代理沿用项目规则，不采用上游强制 direct，也不允许资源缺失时回退 CDN。

MCP UI 在上游只支持本地桌面 workspace；Web、手机、远程 workspace 和初始化失败继续普通 MCP 卡降级。Gen UI 可通过既有远端服务读取执行机器上的文件，再由桌面呈现；Web 和手机没有该沙箱时继续 HTML 降级。本轮应保留这些能力边界，不扩大承诺。[插件 UI 契约](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/ui/src/plugin-ui/CONTRACT.md)，[Gen UI 服务契约](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/services/src/gen-ui/CONTRACT.md)。

关键上游入口：[ApplyPatch](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/core/src/tool/handlers/apply-patch.ts)、[工作流补全服务](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/bootstrap/src/app/dynamic-workflow-run-fill.ts)、[页面服务桥](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/services/src/plugin-ui-bridge/contract.ts)、[Gen UI 展示契约](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/ui/src/gen-ui/CONTRACT.md)。

**可以同步但建议另选范围的能力**

本节标题保留初版分类。项目所有者已选择本节全部能力，明确排除其中 Superpowers / 模拟器、Server 直连和手机远控 / Android 三项；其余七项已纳入新版计划。以下判断结合新增核对结果修订，不能再理解为建议全部暂缓。

| 内容                       | 详细判断                                                                                                                                                                    | 难度与方法                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自定义子 Agent 配置        | 新增 Host 所有的配置缓存、监听与完整 snapshot；父 turn 使用已解析结果，减少重复读文件和过期结果回填。适合 TCode，但需保留 Hub 模型、旧配置及当前子 Agent 边界               | 中至高。先固定用户/项目覆盖、模型 Selection、文件删除与刷新失败语义，再移植 shared 解析器和服务；不能把账号选型分支一起恢复                                       |
| Output Styles              | 新增共享类型和样式文件管理服务；复核未找到完整 UI 消费接线，内置的三个样式 content 均为空。TCode Core 已有 prompt 消费与回合快照                                            | 中至高。本轮复用服务与既有 Core，补最小管理入口和发送接线；只让有实际内容的自定义风格生效，不编造空预设提示。设置与文件由目标 Host 拥有，旧 Claude 文件只显式导入 |
| 本地模型和 MCP 配置导入    | 补入或拆分 TOML、Claude/OpenCode helper，调整 settings-sync；TCode 已有相应 MCP 读取路径。Codex 模型 TOML helper 实为序列化且未找到产品调用，不能把新增文件等同于完整新入口 | 中。本轮沿实际导入路径同步增量和测试，等价逻辑保留；用户操作触发，保留 Key 和敏感字段，新增联网来源默认不启用，不恢复第三方 CLI 或账号装配                        |
| 项目记忆语义召回           | 增加 selector、manifest、已读取排除、取消及失效处理；要求模型支持结构化输出。ACTIVE_PROJECT_MEMORY_RETRIEVAL_BRANCH 仍由 false 常量决定为 default-index                     | 高。本轮移植实现、契约和定向分支测试，保留默认关闭及现有记忆开关；默认不新增模型调用                                                                              |
| Memory Dream               | 新增跨会话整理、锁与时机处理；源码明确当前产品不自动触发，远程也拒绝                                                                                                        | 高。保持不接线，不能恢复新的空闲后台任务或额外模型调用                                                                                                            |
| 文档技能内容升级与组织方式 | TCode 来源记录显示已经聚合 ZCode 3.14.4 的四个 0.1.7 文档插件；目标四份内容为 0.1.8。单插件或四插件是管理方式选择，不是新增格式或四个常驻 Agent                             | 中至高。用户已决定保留一个 document-skills 插件和旧身份，升级四份技能、脚本与资料；保留路由、离线渲染与历史引用，无需拆分身份迁移                                 |
| Superpowers 和模拟器扩展   | 新增或纳入内容技能、Android emulator、iOS simulator 等模块                                                                                                                  | 中至高。离线内容可作为显式选择的插件；涉及系统工具和平台支持的内容独立验收，不自动改全局 Agent 工作方式                                                           |
| Server 直连                | RemoteTarget 新增 server URL、临时 token、默认 workspace 和稳定 serverId；补远端连接服务与 UI                                                                               | 高。现有内网远程能力可扩展，但需单独确定服务端登录、凭据 key、identity authority、重连及部署契约，不是只增加一种下拉选项                                          |
| 手机远控和 Android 包装    | 增加外部 relay 注册/配对/鉴权、心跳、确认和重发、手机页面及 Android WebView 包装                                                                                            | 很高。TCode 当前 Hub 未定义这套中继产品契约；若采用，应先设计 Hub 内网接线和默认关闭的开关，保留已有 Host attachment，禁止手机新建 Agent 或 Main 保存业务队列     |
| 回归工具体系               | 纳入 Vitest、WDIO、覆盖率、分片、报告、夹具准入及大量历史测试；部分平台隔离与串行规则有实用价值                                                                             | 中至高。本轮同步适用工具和场景到 .codex-runtime，兼容现有测试；含工具自检、包路径、分片完整性和报告一致性。保留当前命令及工具链，不接入上游 CI                    |

**本轮应排除或保持已有实现的内容**

| 内容                                             | 原因与处理                                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 官方账号、OAuth、Project Token、套餐与 Highspeed | 与 TCode 已裁剪账号体系冲突；保留用户配置的模型与个人 Key。通用结果结算可以拆出，套餐专用请求和 fallback 不接线                                 |
| 官方 MCP 与 Image Search 认证                    | 上游 image-search 仍使用官方 jwt_token MCP；TCode officialMcpInert 必须保持。仅保留历史识别兼容，不开启该联网入口                               |
| Off Peak 闲时任务                                | 属于明确移除功能，新的工具、调度、配额和 UI 分支均不恢复                                                                                        |
| Bots 群聊和外部渠道                              | 新增群提及、队列卡、话题历史、附件中继及群结果投递，依赖本项目不存在的 Bots 产品面；不因缺文件而恢复飞书、Telegram、微信等渠道                  |
| 营销内容、奖励、活动加速卡、私有化申请与官方反馈 | 属于官方服务和业务流程。本地已有 Hub 模板、收件箱、分享与反馈策略继续使用现有 owner 和端点                                                      |
| 遥测构建配置                                     | 上游改成构建期可选 ARMS/事件上报，缺省关闭，但仍能通过构建设置开启；不符合 TCode 固定 false 的规则。禁止复制该 env 重构、上报调用和测试注入端点 |
| 自动更新新总开关                                 | 上游增加构建期开关，缺省不检查更新；整体移植会改变 TCode production 包的 Hub 更新行为。保留本项目更新源和策略，仅选择独立修复                   |
| 官方 CDN 插件图标增强                            | marketplace 新增对官方图标映射 CDN 的请求；即便原市场由用户添加，也不能自动访问额外 CDN。需要该功能时由 Hub 显式镜像或随包提供                  |
| 官方下载、上传和 CI 接线                         | 本项目使用离线发版且没有 CI；不恢复官方模型/CLI 下载、OSS/CDN 上传和上游流水线                                                                  |
| 内置插件 Catalog 与 Runtime 分离                 | 本地已有 suppression、目录详情与恢复的主要规则，uninstall 不删除只读 cache；本轮只补确实缺少的细节和回归，不重复重写                            |
| 当前 Computer Use 与 Hub 版本改动                | 属于现有本地开发成果；保持 helper 代际、共享 node_repl、维护暂停、真实退出确认、安装记录提交顺序和旧会话复用。上游裸文件覆盖会破坏这些边界      |
| 纯导出、格式、历史文档及生成文件                 | 不作为用户功能同步；选定测试确需导出时有界添加。上游新增的 js/d.ts 等构建结果不替代本项目自己的构建                                             |

遥测与更新的关键证据：[上游 env](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/shared/src/env.ts)、[构建期开关规格](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/docs/desktop/build-time-optional-capabilities.md)、[插件市场变更](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/apps/zcode-cli/packages/adapters/src/plugins/marketplace.ts)。

**如何复用上游代码**

移植采用“上游父版本、上游目标版本、当前 TCode 工作区”的三方比较。新模块以完整上游契约与实现为主体，已有大文件只移植需要的函数、调用点和类型增量。只修改 TCode 包名和当前路径、产品文案、公开入口、Hub 端点、联网边界以及与本地开发冲突的装配部分。保留来源与许可，记录哪些字节直接复用、哪些进行了适配及理由，不用虚构的复用百分比说明质量。

当前授权不包含修改 TCode Git 状态，因而不整仓合并、不 cherry-pick、不创建分支、不 add/commit/push。指定提交已在 .codex-runtime 的独立 bare 仓库中，移植补丁可以从该副本按能力导出。新增公网 URL、账号引用和入口会逐项复查，不能以旧品牌字符串替换代替架构适配。

新增 managed 模块复用上游 module、contract、example 和 CONTRACT 声明，加入现有 architecture-policy，同时保留 TCode Hub 和 storage 的规则。依赖只能经过公开入口。大型 legacy 文件不整体扩写，新职责使用上游已有子模块承载；资源运行时的必要例外须与原资源、manifest 和哈希校验一致，不能扩大架构基线来消化违规。

新增 MCP SDK 依赖只引入选定页面功能实际需要的增量，保留既有 Agent MCP 路径。锁文件作精确更新，不整体替换上游锁文件。共享协议先加严格类型和运行时 schema，再连接服务与 UI。

**状态所有者和事件顺序**

发送内容与执行配置在准入时冻结。Renderer 的草稿和乐观显示不成为已接受队列；配置顺序屏障处理未发出的 UI 意图，CommandInbox 仍串行接受真正的命令。

```mermaid
flowchart LR
  Draft[界面草稿及用户选择] --> Barrier[配置顺序屏障]
  Barrier --> Submit[冻结本次发送配置]
  Submit --> Inbox[CLI CommandInbox 串行准入]
  Inbox --> Runtime[现有会话 Runtime]
  Runtime --> Store[既有持久化与规范事件]
  Store --> Desktop[桌面连续流投影]
  Store --> Web[Web 快照及缺口恢复]
```

交互页面复用执行 Host、窗口页面管理器和 Main 的原生资源职责。MCP 权限、调用终态和实例代际仍由 Agent 拥有；Main 不保存任务、输入队列或交互状态。Gen UI 文件允许沿用上游的 fork 父文件引用规则，受控输出根仍是文件读边界，当前 identity/session 仍是交互状态边界。

```mermaid
flowchart TD
  Card[聊天或侧栏页面入口] --> Hook[现有 hooks 与服务契约]
  Hook --> Agent[Agent 验证 MCP 来源与实例]
  Hook --> ExecHost[执行 Host 校验 Gen UI 文件]
  Agent --> Bridge[Host 转发已验证资源]
  ExecHost --> Bridge
  Bridge --> Main[Main 沙箱及原生权限]
  Main --> Page[窗口唯一页面管理器]
  Page --> State[本机 Host 保存 Gen UI 状态]
  Page --> Followup[既有会话后续消息入口]
  Followup --> Inbox[CommandInbox 准入]
```

工作流补全按 runId 排队，在读取当前脚本之后编译、检查站点稳定性与模型绑定，再由引擎同步提交有效脚本和 journal，成功之后更新草稿。不同 run 不互相等待；拒绝和 stale 结果不能更新新 run。

```mermaid
sequenceDiagram
  participant Tool as 补全工具
  participant Service as 同 run 串行服务
  participant Engine as 工作流引擎
  participant Journal as 运行事实
  participant UI as 桌面或 Web 投影
  Tool->>Service: 指定 run 与 hole 及函数体
  Service->>Service: 读当前脚本并验证
  Service->>Engine: 提交有效脚本与站点表
  Engine->>Journal: 写脚本及 hole filled 事件
  Engine-->>Service: 放行等待分支或拒绝
  Journal-->>UI: 原有事件与快照
```

**待确认的开发计划**

原六阶段方案已被[新版九阶段计划](./upstream-sync-aac475.md)替代。新版覆盖全部 22 个工作项，新增子 Agent / 风格 / 导入、记忆、单文档插件升级、回归工具的实施与验收，列出具体规格和现有文档更新清单。计划已批准并已实施，最终结果以同步记录中的当前证据为准。

**全面验证方案**

下表保留初次分析的基础验证面；扩展范围的完整矩阵、四格式文档验证和工具自检以新版计划第九节为准，不能只执行旧表交付。

| 验证面          | 必须覆盖的场景                                                                                                                                                                          | 所需证据                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 现有仓库回归    | 按当前 package.json 和真实文件枚举全部现有测试，当前清单有 108 个 .test.ts/.tsx/.mjs 文件；Hub 测试、CLI 依赖闭包、共享、服务与 UI 各使用可用入口；新增 .codex-runtime 测试单独纳入枚举 | 文件数、用例数、成功/失败/跳过、完整日志；不沿用旧发版通过数                                                         |
| 静态门禁        | 必须执行 pnpm typecheck、pnpm lint 和 architecture:check --changed；检查改动格式、公开入口、依赖方向、旧品牌和新增外联目标                                                              | 真实退出码和诊断，存量失败与本轮新增分别报告；不整体格式化本地改动                                                   |
| 内网守卫        | telemetryGuard、tcodeEndpoint、officialMcpInert、offPeakInert、官方市场及相关平台守卫                                                                                                   | 固定遥测 false、官方账号/闲时惰性、默认联网工具关闭；相应源码与测试结果                                              |
| 浏览器权限      | 白名单、敏感项、未知权限、允许/拒绝/关闭、并发去重、导航及旧窗口、重启持久记录、站点设置和清数据；摄像头/麦克风、剪贴板读取、地理、通知、设备、屏幕共享                                 | 回环测试页面侧结果、真实弹窗、持久数据；硬件不可用时保留设备未验证项。复制、全屏、截图、录屏和虚拟剪贴板回归单独验证 |
| Agent 与模型 IO | 回环 HTTP 状态及断开、代理与取消；运行/排队/held/编辑/重试/停止/compact/fork/冷恢复；真实模型文本、工具、多媒体与三种已支持协议                                                         | 单测及协议事件，真实模型与会话证据；桩协议通过不等于真实模型理解通过                                                 |
| ApplyPatch      | 新增/更新/移动/删除，匹配失败，非法/空补丁，权限拒绝，编码及换行，文件并发改动，批量校验和 IO 中途失败                                                                                  | 真实隔离文件及 before/after、错误码、会话差异记录；不声称未实现的跨文件事务                                          |
| 工作流          | 旧脚本提交与重启、恢复重放、并发调整、actor 模型；多个 hole、并行补全、同 run 串行、拒绝/编译失败/站点不稳定、取消及进程退出、持久脚本一致性                                            | engine/journal 断言与真实 UI 结果；通知及快照的两种交付语义                                                          |
| MCP 页面        | 工具 UI 和 surface、握手、普通卡降级、资源/MIME/体积、订阅、工具调用/审批/取消、sampling、页面工具、只读及隐藏页面、reload、容量及资源回收                                              | 模拟服务协议与真实桌面 guest 交互分别记录；同路径不同 identity、旧实例迟到响应不能串用                               |
| Gen UI          | HTML 片段、多种标记、流式完成门禁、非法内容、路径越界、符号链接、Home 工作区、fork 父文件引用、远端文件读；交互状态、tweak、展开不重挂、复制图像、后续消息、外链真实手势                | 真实文件与桌面页面、状态重开和事件顺序；额外网络拒绝及离线 vendor 加载证据                                           |
| 本地改动交叉    | Computer Use 安装/启停/更新/卸载、旧会话、共享 node_repl、MCP 活跃调用拒绝维护、失败回滚、helper 退出、插件页面撤销、内部插件隐藏                                                       | 原已有测试加新交叉场景；资源代际、安装记录、运行进程与 UI 状态一致                                                   |
| UI 与布局       | 桌面 960/1280/1920 宽度、手机 Web 320/390/430，亮/暗、中/英文、100/125/150% 缩放、长名称/路径、多页/多窗、分屏、滚动、焦点与键盘、弹窗遮挡和释放后的空容器                              | 每场景截图及布局断言；零溢出、必要按钮可达、text-ui 字号与主题变量，真实桌面交互与响应式 Web 分开记录                |
| 真实打包与升级  | production Windows 当前候选包启动、运行工具、页面资源和所有依赖哈希、旧数据与配置保留、重启续聊、卸载重装插件；Hub 若有改动则类型/契约/真实运行                                         | 明确 executablePath、包内资源与启动链路，不能用开发态替代包验证；Hub 自动更新接口继续使用本项目契约                  |
| 外联验证        | 按 egress-verification 组合解析拦截、捕获代理、连接采样和 NetLog；覆盖启动、空闲、设置、模型、MCP、插件页面、Gen UI、分享、Hub 更新和退出，含正向对照                                   | 列出允许地址和未覆盖场景；默认关闭能力没有请求；没有发现未授权目标不等于证明绝不存在                                 |
| 平台与远程      | Windows 实机优先；已有可用 WSL/SSH/Docker 环境分别验证；Web 与远端不支持页面的正确降级，保留现有恢复语义但不新增手机远控或 Server 直连。其他系统与设备按可用环境验收                    | macOS/Linux/ARM 无实机时列未验证，不将本地远程 identity 夹具当作真实 SSH 或手机结果                                  |

上游测试以 Vitest、WDIO 等形式提供。优先复用对应断言、场景和测试资产，只改 TCode 包名、隔离路径及明确的产品差异；需要的运行器与配置放入 .codex-runtime，不为了导入全部上游测试而修改仓库所有测试入口。现有测试只读运行，新增用例和需要适配的副本也放该目录。测试的 TEMP、TMP、缓存、数据、数据库、模型日志、截图和打包输出都留在同一清理边界，凭据不进入报告或源码。

**需要项目所有者确认的具体选择**

范围扩展、三项排除、浏览器运行期授权和单文档插件已经由项目所有者决定，不再作为待选问题。新版具体实施计划已获批准；响应风格的最小接线、记忆保持上游未启用状态，以及插件页面联网默认关闭并要求显式域授权的方案均在新版中说明。

**当前证据边界与保留材料**

分析中没有修改 TCode 业务源码、spec、包清单或 Git 状态。初始 73 项文件的哈希、Git status 与 HEAD 复核一致。freshness 的默认 fetch 因 .git 写入限制失败，随后完成 no-fetch 检查，并通过只读 ls-remote 核对远端 main。最初环境自带 Node/pnpm 与仓库版本不符，架构门禁已在切换到指定版本后重新执行。

上游完整文件清单、父/目标源码和分组补丁已盘点，关键安全、状态、协议、页面、网络、工作流和裁剪交叉点已深读；没有逐行人工审阅全部 194 万新增行，也没有运行上游全量测试。功能和布局结论属于待实施验收项；typecheck、lint、真实应用、打包、设备和外联测试会在计划确认后按上述矩阵执行。

材料均保存在 C:/Users/WorkStation/Projects/FullStack/tcode/.codex-runtime/upstream-aac475：独立 repo.git、parent.zip 与 target.zip、目标源码 target、完整文本差异 upstream-full.patch、逐文件 commit.json/name-status.txt/numstat.tsv、结构比较 comparison.json、分组 diffs，以及工作区基线 tcode-baseline.json。本轮已生成生产候选并执行实际包、隔离升级与文档渲染验证，当前状态和证据见同步记录。
