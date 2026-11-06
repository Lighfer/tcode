# TCode 同步 ZCode 3.16.3 / 3.17.2 完整实施计划

整体已批准实施。清单包含全部适用官网功能/修复、已确认关联diff及16内置插件/12 Hub插件兼容；等价项保留回归，明确架构/信任边界的动作说明后不移植，证据不足项保留查证与必要补丁工作。对应[逐条分析](upstream-sync-3.17.2.analysis.md)和[精确来源](upstream-sync-3.17.2.sources.json)。

## 已确认执行范围

- 本轮明确排除Sites与Image Search，不实施其插件/后端，不计入本轮完成标准；两组从本轮工作包和成本中扣除，原官方能力仍保留逐条来源供追溯。
- Electron44.7.0、运行目录迁移及四处项目AGENTS文本均获批；迁移已完成，source-assets、10执行语法与新旧QA锁路径拒绝均有本轮证据。产品正按工作组实施，定向证据见验收记录；最终产物和真实PC验收尚未完成。
- 本轮只交付Windows x64；Mac/Linux相关能力保留，平台专项实际验收后续执行，不冒称已通过。
- QA统一.agent-runtime/upstream-sync-3.17.2/qa，独立工具链/锁不得写入产品pnpm-lock。完成标准包含宿主隔离测试、已安装插件真实升级/数据保留、最终Windows客户端及Hub/插件交付。

## 已批准的实施决策

1. 采用官方Computer Use新实物输入和三处本地修复，4–7人日，分发新版本0.6.6，已发0.6.5原字节保留。Hub同时保留两份真实分发包，按可信客户端能力选择；agent-desktop替代方案不进入本轮。
2. Sites与Image Search本轮明确排除；不实现插件/后端，不以静态子集或空接口代替。
3. Electron44.7.0与Builder26.17.0升级已批准，当前交付Windows x64。macOS13下限作为随Electron44的兼容边界记录，Mac/Linux真实产物验收另行执行；不能用Windows结果替代。Computer Use的ABI与最终宿主一起验证。
4. 运行目录和四处项目AGENTS文本已批准，在正式代码施工前的静止窗口完成一次性迁移。后续统一使用.agent-runtime，不再重复询问或安排第二次改根；全局/CLI指令不在变更范围。

## 人日、模型与唯一owner

按熟悉仓库工程师估算，已批准范围的基准约 **121–208人日**（原基准141–242扣除本轮排除的Sites18–30及Image Search2–4）。这是包含已完成迁移在内、当前已定位工作及有界调查的范围基准工作量，不是完整交期承诺，不含环境/机器/凭据/服务器等待与正式部署发布。各组包含spec/实现/定向测试；最后一组只计集中产物验收。跨报告的个性化、草稿App、终端、清理、REPL已去重，agent-desktop替代不计入本轮总和。组件丢失修复归因未定位，其额外实现成本尚不确定；MCP草稿名称虽未唯一归因，已证草稿App的3–5人日已计入。

| 工作组                                                | 唯一owner          | 建议模型/思考级别     | 人日    | 依赖                                                                                                       |
| ----------------------------------------------------- | ------------------ | --------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| 权限、脚本和子代理继承                                | 权限负责人         | gpt-6.1-sol / high    | 6–10    | 运行目录安全迁移与现行引用                                                                                 |
| 会话归属与完整资源关闭                                | 会话运行时负责人   | gpt-6.1-terra / xhigh | 11–18   | 运行目录安全迁移与现行引用；权限、脚本和子代理继承                                                         |
| 自动Git安全                                           | 上下文负责人       | gpt-6.1-sol / high    | 2–3     | 运行目录安全迁移与现行引用                                                                                 |
| 上下文公告、Read与压缩恢复                            | 上下文负责人       | gpt-6.1-terra / xhigh | 8–13    | 运行目录安全迁移与现行引用；自动Git安全；会话归属与完整资源关闭                                            |
| 过滤终止、服务端工具轮与历史归一化                    | 模型协议负责人     | gpt-6.1-sol / high    | 5–9     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| MCP离线Node、诊断、隔离与取消                         | MCP负责人          | gpt-6.1-sol / high    | 6–10    | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| 项目声明信任和配置作用域                              | 权限负责人         | gpt-6.1-terra / high  | 3.5–6   | 运行目录安全迁移与现行引用；权限、脚本和子代理继承；MCP离线Node、诊断、隔离与取消                          |
| Hook错误策略、上下文和预算                            | 工具执行负责人     | gpt-6.1-sol / high    | 3–5     | 运行目录安全迁移与现行引用；项目声明信任和配置作用域                                                       |
| Bash尾部和消息前置校验                                | 工具执行负责人     | gpt-6.1-sol / high    | 2–3     | 运行目录安全迁移与现行引用；Hook错误策略、上下文和预算                                                     |
| 可信自动化自暂停和压缩模型冻结                        | 协议负责人         | gpt-6.1-sol / high    | 3–5     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| REPL可信账本与无进展提示                              | 浏览器工具负责人   | gpt-6.1-sol / high    | 4–7     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| SSH/WSL/Docker故障与退出结算                          | 远端负责人         | gpt-6.1-sol / high    | 2–4     | 运行目录安全迁移与现行引用                                                                                 |
| 紧凑连接搜索                                          | 连接UI负责人       | gpt-6.1-sol / high    | 1–2     | 运行目录安全迁移与现行引用                                                                                 |
| 保活终端代理重绑                                      | 终端负责人         | gpt-6.1-sol / high    | 1.5–3   | 运行目录安全迁移与现行引用；SSH/WSL/Docker故障与退出结算                                                   |
| 坏配置保护与无项目迁移                                | 配置负责人         | gpt-6.1-sol / high    | 1.5–3   | 运行目录安全迁移与现行引用                                                                                 |
| 统一远程数据同步：六类双向比较/显式导入与模型配置状态 | 同步负责人         | gpt-6.1-sol / high    | 8–13    | 运行目录安全迁移与现行引用；坏配置保护与无项目迁移；项目声明信任和配置作用域；SSH/WSL/Docker故障与退出结算 |
| 个性化用户指令编辑                                    | 设置负责人         | gpt-6.1-sol / high    | 1.5–2.5 | 运行目录安全迁移与现行引用；坏配置保护与无项目迁移                                                         |
| 草稿MCP App和授权首发                                 | 插件UI负责人       | gpt-6.1-terra / high  | 3–5     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭；MCP离线Node、诊断、隔离与取消                          |
| HTML目录授权边界                                      | 桌面浏览器负责人   | gpt-6.1-sol / high    | 3–5     | 运行目录安全迁移与现行引用                                                                                 |
| 工作流配额到期恢复                                    | 工作流负责人       | gpt-6.1-sol / high    | 1–2     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| SQLite同步事务、列级PATCH与恢复                       | 存储负责人         | gpt-6.1-terra / high  | 2–4     | 运行目录安全迁移与现行引用                                                                                 |
| 完整项目批量管理、清理与目录/新任务修复               | 项目负责人         | gpt-6.1-terra / high  | 6–10    | 运行目录安全迁移与现行引用；SQLite同步事务、列级PATCH与恢复；会话归属与完整资源关闭                        |
| IME发布与草稿真实快照                                 | Composer负责人     | gpt-6.1-sol / high    | 2–3.5   | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| 帮助、文件树、未读、市场返回与托盘                    | 桌面UI负责人       | gpt-6.1-sol / medium  | 2–4     | 运行目录安全迁移与现行引用                                                                                 |
| 长会话历史/尾轮分区渲染                               | 投影负责人         | gpt-6.1-terra / high  | 3–5     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| 图片标注、整卡预览、文件定位与卡片刷新                | 预览负责人         | gpt-6.1-sol / high    | 3–5     | 运行目录安全迁移与现行引用；会话归属与完整资源关闭                                                         |
| 下载识别、提交URL恢复与guest重绑                      | 浏览器负责人       | gpt-6.1-sol / high    | 2–3     | 运行目录安全迁移与现行引用；HTML目录授权边界                                                               |
| 插件全部更新、后台保留与Hub推荐启动区                 | Plugin UI负责人    | gpt-6.1-sol / high    | 2–3.5   | 运行目录安全迁移与现行引用；MCP离线Node、诊断、隔离与取消；草稿MCP App和授权首发                           |
| 全部适用模型模板和能力规则                            | 模型负责人         | gpt-6.1-sol / medium  | 1–2     | 运行目录安全迁移与现行引用                                                                                 |
| Electron44、平台图标/语言与最终包裁剪                 | 构建负责人         | gpt-6.1-terra / high  | 5–8     | 运行目录安全迁移与现行引用                                                                                 |
| 缓存EXDEV与组件缺失恢复调查                           | 播种负责人         | gpt-6.1-sol / high    | 1.5–3   | 运行目录安全迁移与现行引用                                                                                 |
| 四办公插件、office-runtime与预览衔接                  | 办公插件负责人     | gpt-6.1-sol / high    | 4–7     | 运行目录安全迁移与现行引用；MCP离线Node、诊断、隔离与取消；插件全部更新、后台保留与Hub推荐启动区           |
| 官方Computer Use新输入、三修复与多光标                | Computer Use负责人 | gpt-6.1-terra / high  | 4–7     | 运行目录安全迁移与现行引用；Electron44、平台图标/语言与最终包裁剪；REPL可信账本与无进展提示                |
| 其余内置插件内容与缺失源码恢复                        | 内置插件负责人     | gpt-6.1-sol / medium  | 2–4     | 运行目录安全迁移与现行引用；插件全部更新、后台保留与Hub推荐启动区                                          |
| Hub十二项离线插件兼容                                 | Hub插件负责人      | gpt-6.1-sol / medium  | 1–2     | 运行目录安全迁移与现行引用；MCP离线Node、诊断、隔离与取消；插件全部更新、后台保留与Hub推荐启动区           |
| 运行目录安全迁移与现行引用                            | 迁移负责人         | gpt-6.1-sol / medium  | 0.5–1.5 | 已在获批静止窗口完成；后续只保留本轮证据与回退映射                                                         |
| 集中还原、真实PC和最终产物验收                        | 集成验收负责人     | gpt-6.1-terra / high  | 4–7     | 全部适用实现组完成；仅环境准备可提前                                                                       |

当前由主线程审核调度，runtime/共享协议、UI/项目/浏览器、插件/构建/Hub三个实施负责人并行；同一文件保持一个写入负责人。高风险状态/权限/时序使用高思考级别。实际电脑操作统一用gpt-6.1-terra，按视觉判断需求选强度；不使用astra级模型。

## 每组交付内容与验收

### 权限、脚本和子代理继承

权限负责人；6–10人日。

官网覆盖：修复计划模式下可能放行高风险操作的问题；子任务权限与主会话保持一致，计划模式下同样受限；自定义命令中的脚本改为经权限确认后执行；修复 Windows 上插件命令路径导致脚本出错的问题。

关联diff：sed只读分类脚本执行缺口。

官方复用入口：[apps/zcode-cli/packages/core/src/permission/service.ts:498 private checkPlanMode(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/permission/service.ts#L498)；[apps/zcode-cli/packages/core/src/tool/executor/permission-flow.ts:254 decision.optionsPolicy](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/permission-flow.ts#L254)；[apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts:619 function resolveSubagentPermissionMode(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts#L619)；[apps/zcode-cli/packages/bootstrap/src/subagents.ts:217 permissionModeRestrictOnly: true](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/subagents.ts#L217)。其余函数与本地直接调用方见逐条sources。

- 修复计划模式下可能放行高风险操作的问题：优先官方a9完整hunk：Plan gate只收紧，返回undefined后继续原模式；MCP非只读在build/edit Plan单次ask且no-always-allow；guardedSingleUseAsk保留；destructive拒绝。将decision.optionsPolicy贯通本地permission-flow/request/broker/UI，保留0.0.16模型代审且Plan不进入代审，Hook/project规则顺序按官方现有契约，不扩大重构。
- 子任务权限与主会话保持一致，计划模式下同样受限：原官方Explore继承父模式与PermissionService、插件permissionModeRestrictOnly+restrictPermissionMode、childExecutionState及resume.executionStateOverride和必要types/parser hunk整体移植；非Plan时保留显式用户profile；父任务处于Plan时，任何显式profile、插件模式或恢复路径均不得放宽父Plan，这是本地已确认漏洞的修复要求。插件restrictOnly边界继续保留。检查所有Agent/Explore同步后台入口共用createDefaultSubagentPort。workflow actor保留创建时快照语义，以Plan不准创建执行型工作流为前置验证，不扩大到无关权限规则。
- 自定义命令中的脚本改为经权限确认后执行：原官方contracts handOff+bootstrap/CLI两入口+调用方去executionPort和专用执行器删除整体移植；先转换command正文后替换用户参数，不能把参数中的!反引号提升为新脚本。保留TCODE/CLAUDE变量兼容，未可解析变量显示未执行；审批必须覆盖实际命令全文。
- 修复 Windows 上插件命令路径导致脚本出错的问题：与custom-command-shell-approval同批移植最终a9解析/变量替换函数与测试，不额外发明全局路径替换；仅识别Windows绝对路径，URI/普通文本不改。
- sed只读分类脚本执行缺口：成套采用最终官方sed白名单与flags，保留既有Bash AST argv；与Plan权限验收共享，不能仅修Plan总闸而留只读错误分类。

验收：

- build/edit + Plan下js/MCP写工具需单次审批，readOnlyHint不能取消原审批；destructive拒绝；yolo+Plan亦不能执行普通写工具。
- Plan ask不展示始终允许/完全访问；guarded危险规则仍单次人工确认，模型代审不会放宽。
- 项目deny/ask、Hook修改输入重判、权限恢复与冷恢复投影不绕过Plan；移植官方permission-service/guarded-mode断言并补TCode代审集成用例。
- 父build/edit/guarded/Plan下Explore、插件general-purpose、自定义profile和恢复child分别验证。
- 父工具deny/allow会话授权对子生效；插件bypass不能提权；Plan child不能写；恢复前父降权后child按本次权限。
- 脚本工作流/动态workflow已有run权限快照不被当前UI模式误覆盖，Plan发起执行型workflow仍被阻止。
- 解析含无害标记脚本时落盘副作用0，直到模型调用Bash且权限批准才执行。
- Plan禁止写动作，拒绝后不执行；inline/fenced、参数注入、插件变量、缺变量、空块分别验证。
- 应用/CLI两条路径保持一致，TCode edit模型代审按既有策略仅处理可代审普通Bash，不跳过强制确认。
- C盘路径含中文/空格，带引号和不带引号模板均按官方契约处理；审批所见与实际执行同一命令。
- POSIX路径、CLAUDE/TCODE_PLUGIN_ROOT/DATA和参数文本互不误改。
- e、s///e、后置-e/-f/-i不得免审；sed -n 1,3p file与stdin替换保持；经真实permission纯夹具验证ask/deny。

### 会话归属与完整资源关闭

会话运行时负责人；11–18人日。

官网覆盖：修复会话切换与恢复时的归属问题，避免串到其他会话。

关联diff：Runtime关闭和退役等待真实资源释放；子代理资源所有权与独立模型准入；脚本与动态工作流关闭创建竞态。

官方复用入口：[apps/zcode-cli/packages/bootstrap/src/zcode-protocol/server-operations.ts:1741 export async function validateSessionActivationWorkspace](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol/server-operations.ts#L1741)；[apps/zcode-cli/packages/bootstrap/src/session-lifecycle/controller.ts:23 export class SessionLifecycleController implements SessionLifecycle {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/session-lifecycle/controller.ts#L23)；[apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts:316 workspacePath: this.config.workspacePath](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts#L316)；[apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts:384 retire(): Promise<void>](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts#L384)。其余函数与本地直接调用方见逐条sources。

- 修复会话切换与恢复时的归属问题，避免串到其他会话：优先移植官方validateSessionActivationWorkspace/resolvePersistedDirectorySession、协商sessionDirectorySource并将目录来源与实际session id分开；子runtime补workspacePath/identity继承。生命周期controller只纳入实际并发初始化/关闭必需hunk，保留owner/lease、CommandInbox、stale run和本地无Source Server架构。共享client登记路由仅在当前调用链确有共享时接入，不能新增共享状态为补丁造前置。
- Runtime关闭和退役等待真实资源释放：采用owned-work集合和幂等close/retire、封准入→取消/等待工具/child/辅助任务→MCP/execution/REPL/browser→store顺序；联动session生命周期controller/App.close/CommandInbox，不改变owner/lease。
- 子代理资源所有权与独立模型准入：采用ownedRuntimes、runner track/close与child close/retire、bootstrap按父session提供admission；同subagent.ts与权限继承一位owner整合，保留model-review/provider配置。
- 脚本与动态工作流关闭创建竞态：采用shutdown/running/children、creation tracking、quiescence release ledger/drain及幂等retry；world-read/artifact publish纳入在途工作，保留journal owner和run权限创建快照。

验收：

- 同路径不同identity拒绝恢复，active会话错误restart请求不得先释放合法实例；旧本地无identity fallback和旧WSL修复保留。
- 子会话在cd后恢复继承父项目目录来源，不生成新主任务；父链删除/环/跨identity拒绝。
- 并发create/resume/restart关闭无僵尸runtime或迟到投影，desktop-continuous与web-remote-replayable分别验证。
- abandon后关闭不早关SQLite；Bash/title/extraction/权限等待取消；自然retire等必要后台任务；重复close幂等、清理失败可见且可重试，不误停他会话。
- completed/background/创建失败child均释放；同父共享限流、Retry-After生效，异父隔离；取消不放大调用。
- 种子恢复中关闭无遗留；取消写cancelled，成功activity不因清理失败改failed；App.close接收释放错误；amend只等turn原语义保留。

### 自动Git安全

上下文负责人；2–3人日。

关联diff：自动Git快照执行来源和环境隔离。

官方复用入口：[apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts:367 export function automaticGitEnv](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts#L367)；[apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts:423 export async function findExecutableOnPath](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts#L423)。其余函数与本地直接调用方见逐条sources。

- 自动Git快照执行来源和环境隔离：完整采用官方PATH绝对git、安全参数/env、禁hook/fsmonitor副作用、GIT配置镜像/污染清除、取消/超时，保留本地中文日志。

验收：

- 隔离夹具cwd假git不调用、fsmonitor/hook不执行、GIT_DIR/GIT_CONFIG污染无效；Windows含空格PATH与LFS有效；取消及时结算。

### 上下文公告、Read与压缩恢复

上下文负责人；8–13人日。

关联diff：真实仓库识别和动态上下文公告；Read范围视图和并发快照顺序恢复；压缩后文件恢复遵守当前Read deny；Read空文件和非首行部分视图提示；Bash cwd保留workspace根路径写法。

官方复用入口：[apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts:53 export async function resolveIsGitRepository](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/context/git-snapshot.ts#L53)；[apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts:195 export function refreshRestoredAnnouncements](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts#L195)；[apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts:79 export async function appendRuntimeContextAnnouncements](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts#L79)；[apps/zcode-cli/packages/core/src/agent/read-file-state-hydrator.ts:33 export async function hydrateReadFileStateFromSession](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/agent/read-file-state-hydrator.ts#L33)。其余函数与本地直接调用方见逐条sources。

- 真实仓库识别和动态上下文公告：采用真实路径.git文件识别、字段并行采集、contextSourcePort动态environment/model/date/style/skills公告及compact重述/resume刷新；父子共用now，保留system-role与AGENTS层次和身份。
- Read范围视图和并发快照顺序恢复：采用snapshotIndex/requestedPath/range-full末次写入、跳过unchanged伪快照、retainContextSeeds/restoredFromSession；同步Read/Write/Edit/内联workflow快照写方及resume/rewind。
- 压缩后文件恢复遵守当前Read deny：采用官方先选后重读当前磁盘、原始与规范化path deny、指令/plan/MEMORY排除、预算与持久成功后更新live表；不弹审批、不跑Hook，不新增状态owner。 新压缩公告/摘要采用commitMessageBundle同一同步事务，失败回滚，不另造连接锁。
- Read空文件和非首行部分视图提示：采用最终Read formatter、partialViewNotice批次附件与结果结算，不能削弱token上限。
- Bash cwd保留workspace根路径写法：采用官方findContainingPair仅做边界判断，写回原workspaceRoot+relative，保持main/child限制。

验收：

- 非仓库→仓库、仓库symlink→外部、git init后冷恢复、无提交分支、跨天compact；修改MEMORY后resume模型内容与Read水位一致；同cwd不每轮Git。
- full→range→重启→full与live一致；并发反序完成恢复一致；unchanged不增加readAt；rewind保留未覆盖MEMORY种子；外部修改不当作已读。
- 压缩前外部改/删文件与新增相对/绝对deny：不泄露缓存旧正文；5文件与token预算正确；失败不提交新read水位。
- 注入消息批写中间失败，摘要/公告回滚且另一session成功写不被误回滚。
- 空文件/指定空行准确，offset>1视图行号与下一页offset准确；批次提示只一次；普通/wasted call兼容。
- symlink/大小写/private别名同目录无伪变化；进入子目录保留写法；越界仍重置原根。

### 过滤终止、服务端工具轮与历史归一化

模型协议负责人；5–9人日。

官网覆盖：回复被安全策略拦截时快速报错，不再反复重试；模型内置工具的调用过程和结果可完整显示。

关联diff：过滤空assistant后的用户消息合并。

官方复用入口：[apps/zcode-cli/packages/adapters/src/model/runner-diagnostics.ts:435 EMPTY_COMPLETION_RETRY_EXCLUSIONS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/model/runner-diagnostics.ts#L435)；[apps/zcode-cli/packages/core/src/runtime/helpers/model-errors.ts:28 CONTENT_FILTER_FINISH_REASONS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/helpers/model-errors.ts#L28)；[apps/zcode-cli/packages/core/src/runtime/methods/turn-model-step.ts:638 isContentFilteredEmptyModelResult(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/methods/turn-model-step.ts#L638)；[apps/zcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts:96 ProviderBuiltinToolStreamRewriter](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts#L96)。其余函数与本地直接调用方见逐条sources。

- 回复被安全策略拦截时快速报错，不再反复重试：原官方三层hunk同时移植：adapter空结果排除、core错误构造、流式model.ts与turn-model-step.ts判定；本地adapter已拆分completion-diagnostics.ts，应把排除项hunk落在该实际owner，不能整文件覆盖runner-diagnostics。包括providerExecuted工具计数，不能把真实工具响应误判过滤。只对明确finishReason生效，不根据文本猜安全拦截。
- 模型内置工具的调用过程和结果可完整显示：整体移植官方provider-builtin-tool-compat、adapters流式/非流式归一化、contracts类型、core provider-tool-rounds/cards和history hydration必要hunk；不重新执行provider已执行工具。保留本地禁用WebFetch/WebSearch开关，显示能力不自动启用联网内置工具。
- 过滤空assistant后的用户消息合并：直接采用最终归一化函数及测试，与provider工具卡去重一起验证，不重写全部历史。

验收：

- 隔离模型返回other+sensitive、content-filter两种形态，模型调用恰好1次且UI显示归因错误。
- 普通暂时空结果仍走原有有限恢复；有正文/工具调用不被误判。
- 官方adapters/tests/runner-empty-completion-finish.test.ts及core/tests/runtime-model-anomaly.test.ts断言移植到隔离QA后执行。
- 流式服务端多轮完整显示调用与结果，实时/持久化/冷恢复顺序一致且不重复markdown；非流式仅验证JSON未知服务端块兼容与去重。固定a9的modelStreaming=off不切轮、正式入口不使用该路径，不声称非流多轮卡片支持。
- 取消/断流补中断结果，冷恢复顺序与实时相同，客户端执行器调用次数0。
- 内置工具未配对结果保守保留原行为；普通工具/已知SDK server tool不回归。
- 无删除原邻user字节不变；删除点恰好补分隔；含tool_calls不删，cacheControl正确。

### MCP离线Node、诊断、隔离与取消

MCP负责人；6–10人日。

官网覆盖：未安装 Node 的电脑上 MCP 服务器也能正常启动；MCP 启动失败时显示更具体的原因和解决办法。

关联diff：MCP池连接与单lease取消归属；MCP文件配置保留已支持isolation字段。

官方复用入口：[apps/zcode-cli/packages/adapters/src/mcp/node-fallback.ts:199 createMcpNodeFallbackProvider](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/node-fallback.ts#L199)；[apps/zcode-cli/packages/bootstrap/src/app/mcp-node-fallback.ts:28 resolveMcpNodeFallbackProvider](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/mcp-node-fallback.ts#L28)；[packages/desktop/scripts/bundled-npm-assets.mjs:20 BUNDLED_NPM_STAGED_SEGMENTS](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/scripts/bundled-npm-assets.mjs#L20)；[apps/zcode-cli/packages/adapters/src/mcp/index.ts:1912 const statusMessage =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/mcp/index.ts#L1912)。其余函数与本地直接调用方见逐条sources。

- 未安装 Node 的电脑上 MCP 服务器也能正常启动：按官方node-fallback、bootstrap解析、adapter env注入和desktop随包npm staging最小完整移植。shim放PATH末尾，已安装系统Node优先，fallback准备受timeout/cancel约束；固定npm输入纳入source-assets清单，不能运行时自动下载。npx包仍须预装/内网源或用户显式联网配置。
- MCP 启动失败时显示更具体的原因和解决办法：优先a9 statusMessage与sanitize修复、McpFailurePresentation/locales hunk，不引入官方鉴权/套餐提示入口；不按stderr文本改变分类或自动重试。
- MCP池连接与单lease取消归属：移植官方pool controller/lease signal、assertOpen/可取消wait、先记ref后await、session即时关闭/错误汇总；保留本地maintenanceGeneration/activeCalls/共享宿主维护，不整文件覆盖。
- MCP文件配置保留已支持isolation字段：采用最终字段schema和config→McpServerConfig透传，与池/独立文档宿主边界回归，默认隔离策略不变。

验收：

- 隔离PATH移除Node：node/npm/npx分别启动最小无害MCP，带空格/中文路径可用。
- 有Node时系统优先；取消/准备超时停止；纯Node CLI/远端不改变。
- 生产包内npm/license固定输入完整，打包产物启动真实MCP并验证零外联。
- 无害MCP stderr报缺包/路径错误，UI失败摘要+详情具体可见；Bearer、JSON/引号含空格密码和query凭据整体遮盖。
- ANSI去除、限长，中文可读；恢复成功清旧诊断，失败分类/取消/清理不改变。
- 两lease握手中关首个，第二个继续；关闭后connect/revalidate结算且无迟到lease；资源订阅按本lease取消；共享宽限与session即时释放正确；维护换代回归。
- 带isolation配置成功保留，session两会话不共进程，workspace同环境共享；非法值明确诊断，不静默假成功。

### 项目声明信任和配置作用域

权限负责人；3.5–6人日。

关联diff：项目MCP及目录插件显式信任；项目配置不能改写用户运行参数。

官方复用入口：[apps/zcode-cli/packages/bootstrap/src/workspace-mcp-trust/index.ts:22 export type { WorkspaceMcpTrustContract, WorkspaceMcpTrustReview } from "./contract.js";](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/workspace-mcp-trust/index.ts#L22)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol/mcp.ts:85 untrustedProjectMcpServers](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol/mcp.ts#L85)；[apps/zcode-cli/packages/adapters/src/config/schema.ts:315 const projectConfigFileSchema =](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/config/schema.ts#L315)；[apps/zcode-cli/packages/adapters/src/config/file-config.adapter.ts:103 parseConfigFileToRuntimePatchWithDiagnostics(parsed, options.scope)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/config/file-config.adapter.ts#L103)。其余函数与本地直接调用方见逐条sources。

- 项目MCP及目录插件显式信任：完整采用来源标注/digest/user trust/connect gate/UI审核撤销，保留Hub内置可信分发与远端identity；总体计划审批需明确旧“开箱即用”改为官方显式信任语义。
- 项目配置不能改写用户运行参数：完整采用scope参数→project pick/strip→loadProjectFile链，允许MCP/Hook/skill/command及plugins.enabled/options，skills仅绝对路径；用户域全部配置不变。和workspace MCP trust同包，防止“信任了MCP”被扩大成可改全局运行环境。

验收：

- 未审stdio不spawn/HTTP不请求；精确digest批准后连；变args/env/path重审；远端批准落远端用户域；同路径异identity不混；Hook/MCP批准独立。
- project network/CA/storage/dirs/permission不进入RuntimeConfigPatch；同内容放user仍有效；禁用坏字段不影响合法MCP/Hook；相对skills toggle剔除，绝对toggle兼容。

### Hook错误策略、上下文和预算

工具执行负责人；3–5人日。

关联diff：Hook显式onError deny；Hook附加上下文拆分与超限持久化。

官方复用入口：[apps/zcode-cli/packages/core/src/hooks/runner.ts:516 function resolveDenyOnErrorReason](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/hooks/runner.ts#L516)；[apps/zcode-cli/packages/core/src/hooks/configured-runner.ts:112 entry.onError](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/hooks/configured-runner.ts#L112)；[apps/zcode-cli/packages/core/src/tool/executor/hook-flow.ts:251 export async function formatToolHookAdditionalContexts](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/hook-flow.ts#L251)。其余函数与本地直接调用方见逐条sources。

- Hook显式onError deny：完整采用onError schema/contracts/config/信任摘要/UI字段与runner；仅PreToolUse显式deny生效，默认行为兼容，取消仍是取消。
- Hook附加上下文拆分与超限持久化：采用独立投影与统一持久外壳，先过滤CUA凭据再写盘、失败有说明截断、UTF16高代理保护，结算和UI同步。

验收：

- 错误/超时+deny不执行工具；取消不变策略拒绝；默认continue/PostToolUse不拦执行；改声明摘要重新审。
- Pre/Post/Failure每条独立多行保留；超限落盘、失败可读截断；过滤凭据不落盘；工具失败上下文保留且不重复。

### Bash尾部和消息前置校验

工具执行负责人；2–3人日。

关联diff：Bash错误尾部及中文二次预算；SendMessage空白输入在Hook前拒绝。

官方复用入口：[apps/zcode-cli/packages/adapters/src/exec/output-collector.ts:20 class ByteTail](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/exec/output-collector.ts#L20)；[apps/zcode-cli/packages/core/src/tool/executor/result-serialization.ts:75 entry.isModelContentBounded](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/executor/result-serialization.ts#L75)；[apps/zcode-cli/packages/core/src/tool/handlers/send-message.ts:142 function validateSendMessageInput](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/send-message.ts#L142)。其余函数与本地直接调用方见逐条sources。

- Bash错误尾部及中文二次预算：采用execution contracts/collector/adapter/Bash formatter/isModelContentBounded局部门控；不对所有工具跳预算。
- SendMessage空白输入在Hook前拒绝：采用RuntimeInputSchema和validateInput前置工具错误；保留正文有效空白/目标owner，不trim改写消息。

验收：

- 大量中文尾部错误可见、UTF8/UTF16不坏、stdout/stderr预算与artifact截断真实；多chunk内存有界；正常成功/后台结果保持。
- 纯空白Hook/权限/发送副作用0；正常多行原文保持；可理解错误格式。

### 可信自动化自暂停和压缩模型冻结

协议负责人；3–5人日。

关联diff：手动与排队压缩冻结模型选择；自动化自暂停与可信身份全链。

官方复用入口：[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/goal-compact.ts:86 const modelSelection = structuredClone](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/goal-compact.ts#L86)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts:235 const intent = inputIntentMetadataFromQueueItem(queueItem, queueItem.text)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts#L235)；[apps/zcode-cli/packages/core/src/tool/handlers/cron.ts:131 export const cronPauseSelfHandler](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/tool/handlers/cron.ts#L131)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts:328 turnBackgroundAttributionOf({ automationId: queueItem.automationId })](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/queue.ts#L328)。其余函数与本地直接调用方见逐条sources。

- 手动与排队压缩冻结模型选择：采用payload executionState/modelSelection接收边界冻结、intent持久及提升复用；不消费草稿mode/Plan，保留CommandInbox和两种delivery。
- 自动化自暂停与可信身份全链：采用无id输入工具+Host条件pause+用户恢复、显式可信automationId来源/队列/流式结算传递；保留CronCreate防递归，不从模型正文猜目标。

验收：

- A会话选B立即压缩用B；B排队后切C仍B；旧客户端fallback仅接收时冻结；重放不重复执行且lease释放。
- 普通轮/伪前缀不能暂停；真实调度只停自己；重复暂停/终态返回真实false；队列提升和流式保id；恢复后继续按调度。

### REPL可信账本与无进展提示

浏览器工具负责人；4–7人日。

官网覆盖：无进展的重复执行会自动结束并提示。

关联diff：REPL主线程可信调用账本。

插件：node-repl-host。

官方复用入口：[apps/zcode-cli/packages/node-repl-host/src/no-progress-guard.ts:40 export function createNoProgressGuard](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/no-progress-guard.ts#L40)；[apps/zcode-cli/packages/node-repl-host/src/server.ts:280 const hint = noProgressGuard.observe](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/server.ts#L280)；[apps/zcode-cli/packages/node-repl-host/src/server.ts:198 const ledger = createNodeReplCallLedger()](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/server.ts#L198)；[apps/zcode-cli/packages/node-repl-host/src/result.ts:89 export function toMcpRunResult](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/node-repl-host/src/result.ts#L89)。其余函数与本地直接调用方见逐条sources。

- 无进展的重复执行会自动结束并提示：原官方no-progress-guard与server调用点及测试最小移植，保留本地调用账本/ComputerUse桥接，不自行加次数硬中止，不声称必然自动结束。
- REPL主线程可信调用账本：成套采用call-ledger/cua-broker/browser proxy/result与worker最小环境；保留原生独立分发、session信任、latest exact raster成对过滤/去重，不引入session-features使用上报。
- node-repl-host：同步0.7.0调用账本、broker、no-progress提示并保护本地MCP维护生命周期

验收：

- 同码、同结果、调用量阈值准确，同一次最多一个提示；不同session隔离、turn切换清零、缺turn_id不提示。
- 提示不把工具成功改失败、不改结果既有字段；普通长程有进展任务不强制终止。
- 伪run.cuaApp/\_meta不改变可信来源；真实失败不记成功；token隔session/turn且结束失效；frame/image_ref原字节邻接保持。

### SSH/WSL/Docker故障与退出结算

远端负责人；2–4人日。

官网覆盖：远程连接错误原因更具体；远程连接兼容性修复；远程发送延迟优化；远程目录失败保留本地项目；仅远程项目时测试模型；修复部分远程兼容性问题。

官方复用入口：[packages/server/src/remote/sshAuth.ts:95](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/sshAuth.ts#L95)；[packages/server/src/remote/sshAuth.ts:129](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/sshAuth.ts#L129)；[packages/server/src/remote/ssh-backend.ts:118](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/ssh-backend.ts#L118)；[packages/server/src/remote/ssh-backend.ts:644](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/server/src/remote/ssh-backend.ts#L644)。其余函数与本地直接调用方见逐条sources。

- 远程连接错误原因更具体：移植官方server分类和错误透传小块；保留私钥口令识别、安全日志、workspace identity及凭据保存顺序；不引入Source Server架构作为前置条件。若引入公共错误码必须同步shared错误契约。
- 远程连接兼容性修复：按官方连接终态、WSL解析和closeEvent必要hunk移植；保留TCode三次exec探测、远端身份协议与内网资产来源，不抄远端常驻服务/Source Server整套。
- 远程发送延迟优化：不引入Source Server/alias表只为套缓存；保留现有发送冻结/CommandInbox。远程回归记录回车到pending/ACK，只纳入本地被真实证实的额外等待。
- 远程目录失败保留本地项目：保留TCode当前ProjectDirectoryProvider，不整体替换官方统一树。与远端修复包复用一个失败隔离交互验收。
- 仅远程项目时测试模型：取官方fileService回退及依赖；已有connectivityTarget helper保留（本地已有更严remote识别），不把远端路径交本机、不新增隐藏项目。
- 修复部分远程兼容性问题：与3.16.3远程修复合成一个补丁包，原官方backend/closeEvent/wsl-detect/sshAuth/remotePlatformSupport及错误展示hunk最小移植；保留本地window Host/attachment和identity构造，不引入Source Server。错误类明确后再附最小可用fixture验证。

验收：

- 握手超时、已连接后无响应、认证失败、需动态口令和主动取消可区分；不打印凭据。
- SSH握手中取消/释放Promise最终拒绝；WSL欢迎输出不污染身份；被signal终止非成功；旧SSH/WSL/Docker入口不退化。
- 发前不新增远端resolve RTT；同条件远端操作记录pending和ACK时序；此项不是性能提升承诺。
- 一个远端readTree失败保留本地及另一在线Host、失败项显示真实错误可重试；迟到旧source不覆盖新连接。
- 只开SSH/WSL远程tab仍能测试本机全局模型；Host目录创建失败显示明确原因；不创建远端路径或改变活动任务。
- WSL profile噪音/UTF16错误输出、探测首次失败后显式重试、非法user拒绝。
- SSH握手中取消立即结算，迟到ready不复活；信号退出不得成功；连接拒绝和认证失败显示对应原因。
- Desktop实时链路与Web恢复链路保持各自语义，同路径不同远端identity不混用。

### 紧凑连接搜索

连接UI负责人；1–2人日。

官网覆盖：远程设备改为紧凑的可搜索列表。

官方复用入口：[packages/ui/src/settings/SourceServerManagementPanel.tsx:69 matchesSourceServerDeviceSearch](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/SourceServerManagementPanel.tsx#L69)；[packages/ui/src/settings/sourceServerDeviceList.ts:2 export interface SourceServerDeviceRecency {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/sourceServerDeviceList.ts#L2)。其余函数与本地直接调用方见逐条sources。

- 远程设备改为紧凑的可搜索列表：完整采用官方matchesSourceServerDeviceSearch、最近使用稳定排序/冻结排序及紧凑列表交互，接入本地现有连接管理入口。事实来自当前连接/remoteWorkspaceHistory，按Host与workspaceIdentity隔离，不建立SourceServer记录、云设备或第二套Host。

验收：

- SSH主机/用户名/端口/别名、WSL发行版、Docker容器名称搜索不区分大小写，空查询显示全部；在线/最近排序稳定，状态变化不跳位。
- 同路径不同Host不混用；过滤后连接仍是原target，离线记录不伪装在线；中文PC不同窗口宽高可用。

### 保活终端代理重绑

终端负责人；1.5–3人日。

官网覆盖：关闭最后一个终端标签释放后台进程；手机远控终端修复。

关联diff：保活终端服务重绑和迟到输出隔离。

官方复用入口：[packages/ui/src/Terminal.tsx:187](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/Terminal.tsx#L187)；[packages/ui/src/terminal/terminalPanelState.ts:107](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/terminalPanelState.ts#L107)；[packages/web/src/web-remote-control/app/webRemoteControlLifecycle.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/web/src/web-remote-control/app/webRemoteControlLifecycle.ts#L1)；[packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts:21](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/terminal/sidePaneTerminalSessionRegistry.ts#L21)。其余函数与本地直接调用方见逐条sources。

- 关闭最后一个终端标签释放后台进程：直接移植官方两文件关闭标签相关hunk，保留本地workspace切换保活和关闭面板保活；PTY仍由TerminalSession唯一持有和dispose。
- 手机远控终端修复：采用官方createSidePaneTerminalConnection、rebind、迟到回调代际校验、registry的workspace/clientNamespace/terminalOwnerId验证与清理，保留本地workspaceIdentity与终端保活。PC范围不新增手机输入专项或外部relay。
- 保活终端服务重绑和迟到输出隔离：采用connection rebind/代际回调与workspace/namespace/owner约束，适配window Host注册表，不引入外部relay或手机229专项。

验收：

- 单标签关闭descriptor清空且PTY实际退出；面板关闭、任务切换仍保活；多标签仅终止目标；重开懒建新PTY。
- 同persistentKey同owner服务换代后输入/输出/关闭使用新服务；旧服务迟到事件丢弃；同路径不同Host不复用；旧owner释放；正常工作区切换保留scrollback和profile theme；关闭实际终止PTY。
- 同PTY换代理重挂后input/output/close走新代理；旧输出丢弃；同路径异Host不复用id；stale owner释放且重复dispose幂等；桌面重连关键路径。

### 坏配置保护与无项目迁移

配置负责人；1.5–3人日。

官网覆盖：配置文件损坏时不再被覆盖，避免数据丢失；未打开项目时也能完成用户级数据迁移。

官方复用入口：[packages/services/src/fs/atomicFileUtils.ts:293 export async function updateJsonObjectFile](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/fs/atomicFileUtils.ts#L293)；[packages/services/src/settings-sync/settingsSyncService.ts:1105 async function addMcpServerToZcodeConfig](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/settings-sync/settingsSyncService.ts#L1105)；[packages/services/src/skills/skillsService.ts:558 async function writeSkillEnabledMap](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/skills/skillsService.ts#L558)；[packages/ui/src/hooks/useSettingsSync.ts:130 function selectionRequiresWorkspace](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/hooks/useSettingsSync.ts#L130)。其余函数与本地直接调用方见逐条sources。

- 配置文件损坏时不再被覆盖，避免数据丢失：原官方readJsonObjectFileForUpdate/JsonObjectFileUnreadableError/updateJsonObjectFile与上述三个写入方hunk优先移植，坏文件报业务失败且原字节不改，ENOENT才视为空；只更改各自字段并私有原子替换。沿用现有锁能力时须明确契约，不能宣称官方hunk解决跨写者并发。
- 未打开项目时也能完成用户级数据迁移：原官方筛选selectionRequiresWorkspace、合并失败计数、workspaceRequiredCount及完成页提示hunk移植，保留本地不导入官方账号/provider的范围；用户级正常导入，需要项目的项显示失败/原因，不能全局return。

验收：

- 损坏JSON、非对象JSON、权限读取失败均不写，导入/启停给明确失败；合法配置其他字段原样保留。
- 不存在文件可创建；替换失败保留原文；中文路径/权限模式验证。
- 官方updateJsonObjectFile明确不锁read-modify-write，因此并发lost update另列，不能把本项验收当并发事务验收。
- 零项目时用户级技能/MCP/命令成功；项目级项明确失败而非显示完成。
- 用户级+项目级混选结果顺序和计数对齐；切工作区/关闭窗口丢弃旧检测回包。
- 保留既有已选项目迁移正常路径，使用Onboarding真实界面E2E。

### 统一远程数据同步：六类双向比较/显式导入与模型配置状态

同步负责人；8–13人日。

官网覆盖：设置页统一远程数据同步功能；父子技能现在会一起同步，不再遗漏。

官方复用入口：[packages/ui/src/data-sync/ui/DataSyncSection.tsx:28 export interface DataSyncSectionProps {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/data-sync/ui/DataSyncSection.tsx#L28)；[packages/services/src/data-sync/userConfigSyncService.ts:15 export function createUserConfigSyncService(): IUserConfigSyncService {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/data-sync/userConfigSyncService.ts#L15)；[packages/shared/src/remote-sync.ts:3 export interface RemoteSyncWriteAccessResult {](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/shared/src/remote-sync.ts#L3)；[packages/services/src/data-sync/skillDataSync.ts:370 const packed = selected.filter](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/data-sync/skillDataSync.ts#L370)。其余函数与本地直接调用方见逐条sources。

- 设置页统一远程数据同步功能：采用官方data-sync/domain、app、UI及六类用户配置实现：技能、插件、MCP、子智能体、命令、Hook支持双向比较、选择、冲突检查、显式导入及结果。模型配置区按固定a9真实合同只读Personal视图和已有Main provisioning状态/重试，不进入勾选或推送全部；模型写入和凭据仍由原Host链唯一持有，不新增任意双向模型或Renderer密钥路由。目标发现接现有window Host与远端注册表，保留workspaceIdentity稳定键、remoteSessionId路由、Hub与用户覆盖优先级；OAuth不迁移。六类同形操作通过一个严格category的user-config-sync五方法通道分派，复用原文件/配置owner，不向三个旧同步服务各叠加方法。
- 父子技能现在会一起同步，不再遗漏：旧技能同步采用官方最上层选中目录去重，消除父子重复打包与错误大小；统一同步整体采用最终a9 ancestor placement/深度排序/目标已有子技能保护/启用态回滚。

验收：

- 源/目标按完整 identity 隔离，同路径不同 SSH/WSL authority 不混用。
- 本机→远端及反向比较，冲突/跳过/失败分别显示；断连后不得写到本机。
- 模型区只读Personal配置及既有Main provisioning状态/重试，不勾选/推送；凭据不进入Renderer，OAuth不迁移，Hub与用户覆盖优先级保持。Hub插件使用现有安装入口。
- 父+子同选两种顺序，归档子字节一份，父子结果分别准确；仅子、仅父均正常。
- 新版同步若引入：目标已有子技能不得被父覆盖删除；启用态与损坏配置失败回滚一致。

### 个性化用户指令编辑

设置负责人；1.5–2.5人日。

关联diff：个性化编辑既有用户AGENTS。

官方复用入口：[packages/services/src/setting/settingService.ts:410 async getUserInstructions()](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/setting/settingService.ts#L410)；[packages/services/src/setting/settingService.ts:430 async saveUserInstructions(](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/setting/settingService.ts#L430)；[packages/ui/src/settings/PersonalizationSection.tsx:31](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PersonalizationSection.tsx#L31)；[packages/ui/src/settings/PersonalizationSection.tsx:135](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/PersonalizationSection.tsx#L135)。其余函数与本地直接调用方见逐条sources。

- 个性化编辑既有用户AGENTS：采用PersonalizationSection/get/save，写已有用户AGENTS路径，100KB UTF8/FIFO/首次mkdir→锁→0600私有原子写；保留system-role及workspace指令层次。UI/后端同包不重复算。 UI：采用官方PersonalizationSection、设置入口、i18n与真实get/save服务；路径改~/.tcode/AGENTS.md并衔接现有CLI reader，保留system-role和presets，不能把二者合并覆盖。UI草稿按连接generation隔离；本机桌面可写，远控保持官方本地提示边界。后端采用FIFO/锁/0600原子写与100KB合同。

验收：

- 无目录首次保存成功；读等待已接纳写；并发/多窗口冲突真实；100KB中文边界、写失败保原字节、POSIX0600；Agent读到新AGENTS且system-role不变。
- 保存失败切走再返回仍可恢复草稿
- 旧读取不能覆盖已保存内容
- 换服务旧回调不得写新机器
- 外部文件更改与草稿基线正确处理
- CLI新会话实际读到保存内容，system-role保留

### 草稿MCP App和授权首发

插件UI负责人；3–5人日。

官网覆盖：新增 MCP 配置界面（草稿版）。

关联diff：草稿MCP App完全访问授权与首发提升。

官方复用入口：[docs/plugins/draft-mcp-ui-session-spec.md:43 ## 目标与产品约束](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/plugins/draft-mcp-ui-session-spec.md#L43)；[packages/ui/src/settings/McpServerForm.tsx:61 export function McpServerForm({](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/settings/McpServerForm.tsx#L61)；[apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts:77 if (this.sessionPersisted)](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts#L77)；[apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts:58 const pendingPersistence = getPendingSessionPersistence](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts#L58)。其余函数与本地直接调用方见逐条sources。

- 新增 MCP 配置界面（草稿版）：不把已有配置表单或草稿App硬称此条唯一实现。已证草稿MCP App完整接线、retain、授权/首发提升纳入；诊断/信任/作用域配置改进分别采用。
- 草稿MCP App完全访问授权与首发提升：完整采用草稿pane registry/retain/失效、同session提升、pending session persistence等待、sessionPersisted写分支及appliedGrants保存event；不得为授权提前伪建正式任务，保留Composer/Host真实权限owner。UI域统一整合本包。 UI：采用官方有效plugin session投影、打开请求代际、现有prewarm acquire/wait/retain、首发同session提升、完全访问内存授权与首发持久化。复用本地草稿协调器/CommandInbox/lease，不提前创建正式任务，不伪造占位消息，不重建第二份session owner。

验收：

- 取得官方更明确说明或对应提交前，不承诺新增配置编辑器。
- 已有MCP配置表单保持其真实现有功能；草稿会话App按独立验收场景执行。
- 真实SQLite开启FK：未首发草稿授权不写孤儿行；sampling首发落库并发授权不覆盖新权限；发布失败重试复用事件；切pane/关草稿释放；首发同session App持续，mode投影一致。
- 未发消息可打开真实办公App且正式任务数不增加
- 主导航进入既有root草稿保留正文/项目
- 原pane/identity撤销后迟到打开取消
- 首发沿用同session/guest，新草稿分配新session
- 完全访问按当前权限首发持久化，不产生外键错误

### HTML目录授权边界

桌面浏览器负责人；3–5人日。

官网覆盖：限制本地网页预览可访问的范围，提升安全性。

官方复用入口：[packages/desktop/src/main/browser-local-preview/index.ts:21 export function createBrowserLocalPreview](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/browser-local-preview/index.ts#L21)；[packages/desktop/src/main/browser-local-preview/index.ts:100 export function installBrowserLocalPreview](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/browser-local-preview/index.ts#L100)。其余函数与本地直接调用方见逐条sources。

- 限制本地网页预览可访问的范围，提升安全性：原官方browser-local-preview模块+scheme注册+IPC契约/preload/platform bridge+所有导航入口hunk移植；只作用内置浏览器partition，原file handler先封住；HMAC绑定目录、realpath/symlink/UNC/隐藏/父路径拒绝，Host验证guest归属与导航代际。复用IPlatformService，不直接window.tcode。

验收：

- 本地HTML与同目录普通CSS/图片可用；父目录/隐藏文件/根目录/UNC/junction越界/伪签名拒绝。
- GET/HEAD外拒绝，错误归属webContents不能导航，迟到旧请求不覆盖新页面。
- 浏览器自动化、人类输入URL、卡片/文件树打开、刷新/恢复均经同一loader；Web非桌面提示保持。

### 工作流配额到期恢复

工作流负责人；1–2人日。

官网覆盖：工作流因配额暂停后，配额重置时自动继续运行。

官方复用入口：[apps/zcode-cli/packages/bootstrap/src/app/dynamic-workflow-quota-resume.ts:87 export function quotaResumeAt](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/dynamic-workflow-quota-resume.ts#L87)；[apps/zcode-cli/packages/bootstrap/src/app/create-app.ts:100 startWorkflowQuotaAutoResume](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/create-app.ts#L100)。其余函数与本地直接调用方见逐条sources。

- 工作流因配额暂停后，配额重置时自动继续运行：优先原文件、create-app 装配和 run-settled 订阅/释放 hunk；保留现有 execution boundary/owner/lease。仅对当前已支持的 quota stop 形态生效，无 resetAt 不猜测，用户停止/修订优先。不恢复官方套餐或闲时任务。

验收：

- 提前/到期、冷启动到期、用户手动恢复/停止、superseded、同resetAt拒绝不循环。
- 会话关闭取消计时器；重启从journal重建；恢复后终态通知和后台任务追踪正确。
- 官方bootstrap/tests/dynamic-workflow-quota-resume.test.ts已核实存在，适配至本地隔离QA执行；create-app关联装配按实际调用链测试。

### SQLite同步事务、列级PATCH与恢复

存储负责人；2–4人日。

官网覆盖：多会话并发写入异常。

官方复用入口：[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/messages.ts:41](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/messages.ts#L41)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/session-inputs.ts:200](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/session-inputs.ts#L200)；[apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts:379](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts#L379)；[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts:76](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/sessions.ts#L76)。其余函数与本地直接调用方见逐条sources。

- 多会话并发写入异常：移植官方同步repo和fork/shared-import/promote事务内去await小块；SessionStorePort外层Promise接口保留。另补3.16.2 PATCH列更新遗漏，保留TCode time_archived/includeArchived、time_updated不回退和Hub用量监听。不得一并引入purgeSessions/项目删除/commitMessageBundle等非必要新增能力或整体替换storage/index导出。

验收：

- 两个会话并发写：故意A事务中部失败，B成功写仍存在；fork/import/promote各覆盖成功/失败；标题与权限并发都保留；归档列不丢；重启读取一致。

### 完整项目批量管理、清理与目录/新任务修复

项目负责人；6–10人日。

官网覆盖：打开文件夹识别为项目；重启恢复会话保留附加目录；设置批量管理项目并可清理数据；删除项目后新建任务失败。

关联diff：项目永久清理的会话文件所有权执行面。

官方复用入口：[packages/services/src/project-storage/project-repository.ts:246](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/project-storage/project-repository.ts#L246)；[packages/ui/src/root/useRootWorkspaceActions.ts:603](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/root/useRootWorkspaceActions.ts#L603)；[packages/services/src/project-storage/project-repository.ts:90](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/project-storage/project-repository.ts#L90)；[packages/ui/src/project-sidebar/useProjectManagement.ts:137](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/project-sidebar/useProjectManagement.ts#L137)。其余函数与本地直接调用方见逐条sources。

- 打开文件夹识别为项目：本地已有0命中创建/1命中复用/多命中未归类，保留这些契约；采用官方reuseExistingRoot在仓库单事务查建，适配多root/同root多项目歧义，不取官方首匹配擅选。
- 重启恢复会话保留附加目录：保持TCode执行目录快照不可随项目编辑漂移；与并发持久化修复共同回归，避免误将行覆盖问题归为目录解析缺失。
- 设置批量管理项目并可清理数据：移植官方批量管理UI/选择器/真实进度及失败统计、软删/恢复、测量/永久清理接口；复用本地TaskIndexRepo所有权，补CLI session数据与目录记忆/检查点安全purge。采用官方共享引用、运行中跳过、删除前算目录、CLI成功后删Host行、目录失败保留可重试行等机制；不删用户源目录，不越权清远端。
- 删除项目后新建任务失败：隐式继承时按本地只读快照校验同Host有效项目，官方deleted过滤最小适配；显式无效目标仍报错，查询失败不假删，不改远端路由，不清正文附件。
- 项目永久清理的会话文件所有权执行面：成套采用SessionDataFilesPort+protocol、附属child task types、artifact URI引用固定点保护、running整树保留、resident释放、先删应用自有文件再删DB、memory直接子目录边界与symlink不跟随；适配本地TaskIndexRepo/多root/远端Host，归UI项目管理同一owner。

验收：

- 重复打开已有单项目不新增；新目录建项目；共享root多个项目仍不擅选；两窗口并发打开新目录最多一个自动项目。
- 带两个附加目录任务重启恢复一致，后来编辑项目roots不改变旧任务cwd快照。
- 软删可恢复
- 永久清理明确确认
- 跨Host/多root不误删
- 引用/运行中跳过
- 部分失败与重试
- 不删源码目录
- 历史项目软删后快捷键新建可提交
- 草稿输入保留
- 显式deleted仍错误
- 读取失败不清有效归属
- 远端不回退本机
- 只带subagent/workflow/sidechat后代，不删独立fork；被其他任务引用artifact整树保留。
- 运行中父子树保留；文件失败不能先删DB，可重试并报部分失败。
- sessionId/path越界及symlink不跨界；不删用户项目源码；隔离真实SQLite/文件夹量测前后及重启核验。

### IME发布与草稿真实快照

Composer负责人；2–3.5人日。

官网覆盖：长文本和输入法输入卡顿；切任务保留未提交输入法草稿。

官方复用入口：[packages/ui/src/LexicalChatInput.tsx:823](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/LexicalChatInput.tsx#L823)；[packages/ui/src/LexicalChatInput.tsx:973](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/LexicalChatInput.tsx#L973)；[packages/ui/src/v4/ConversationComposer.tsx:973](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/ConversationComposer.tsx#L973)；[packages/ui/src/v4/ConversationComposer.tsx:984](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/ConversationComposer.tsx#L984)。其余函数与本地直接调用方见逐条sources。

- 长文本和输入法输入卡顿：复用官方 publication helper、composition结束调度及onChange接线；保留 TCode mention/inlineReference 节点、离散更新及提交模型冻结。与草稿读取改动成组。
- 切任务保留未提交输入法草稿：取官方snapshot函数和必要生命周期flush小块；保留本地 workspaceIdentity草稿key、项目选择和发送配置冻结；不整文件替换。

验收：

- 长文本输入与中文IME组合时父级发布不随每次候选键线性增长；compositionend后正文、发送按钮和草稿一致；程序化插入/mention正常。
- 中文组合中切任务、关窗、切工作区再返回，文本/editorState/mention一致；A任务草稿不写B。

### 帮助、文件树、未读、市场返回与托盘

桌面UI负责人；2–4人日。

官网覆盖：帮助菜单复制设备号；被中断会话不产生未读提醒；文件树位于预览左侧；插件市场返回与界面修复；更新说明气泡可悬停；未读任务筛选；取消托盘红点并保留任务栏未读。

官方复用入口：[packages/ui/src/WorkspaceHelpMenuButton.tsx:74](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WorkspaceHelpMenuButton.tsx#L74)；[packages/ui/src/WorkspaceHelpMenuButton.tsx:75](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WorkspaceHelpMenuButton.tsx#L75)；[packages/services/src/zcode-agent/zcodeTaskIndexSyncer.ts:191](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/services/src/zcode-agent/zcodeTaskIndexSyncer.ts#L191)；[packages/ui/src/WorkspaceFileTree.tsx:22](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/WorkspaceFileTree.tsx#L22)。其余函数与本地直接调用方见逐条sources。

- 帮助菜单复制设备号：取官方 handler/menu/i18n 小块，保留 TCode 菜单和平台能力；无需账号、遥测或联网。
- 被中断会话不产生未读提醒：取官方中断分支，保留TCode未读权威、run owner和logger；不改任务栏/托盘产品策略。
- 文件树位于预览左侧：仅取官方面板顺序/图标/相关布局状态hunk；保留TCode跨workspace文件入口归属、现有preview回调和resize持久化。
- 插件市场返回与界面修复：返回语义由本地唯一顶栏面包屑承担，核对store/detail/manage的滚动恢复和scope失效；采用官方StoreSection的px-2/font-medium等适用微调。管理入口本地已是齿轮，不照搬官方整行大按钮。
- 更新说明气泡可悬停：保留本地独立Radix provider，在更新说明provider显式声明disableHoverableContent=false以固定可悬停契约；本地没有alwaysDelay上下文，不引入无用途的整个tooltip实现。验证可移入、滚动和点击链接。
- 未读任务筛选：增加unread视图与持久化校验，采用官方selectUnreadProjectRows的非归档、未读、可见项目/置顶/本地无项目过滤、identity去重及排序；在TCode多source结构中适配真实可见性，复用既有未读与任务栏事实，不新增第二套未读写入。
- 取消托盘红点并保留任务栏未读：采用官方删除hunk；dep-refs核实失效导出引用；保留任务栏/Dock和未读状态，不把产品变化描述成数据缺陷。

验收：

- 桌面菜单复制后与 platform.getDeviceId 一致；无可用剪贴板时明确失败。
- 主动停止/被新消息打断/新建任务中断均不增加未读；后台成功、失败和待确认仍按既有规则提醒。
- PC宽高变化时树左预览右、可折叠拖动；跨目录预览不切换任务或污染面板归属。
- 市场→详情→返回恢复滚动；市场→管理→详情→市场；目标远端关闭后返回不会跳错误工作区。
- 实际鼠标移入气泡阅读、滚动、点链接与移出关闭；验证既有sticky滚动scope无退化。
- 去重
- 归档排除
- 清除后退出筛选
- 离线只读投影保留
- 任务栏同源
- 托盘原图不带红点
- 任务栏仍提示
- 多窗口/清零/最小化恢复
- 托盘菜单可用

### 长会话历史/尾轮分区渲染

投影负责人；3–5人日。

官网覆盖：长对话流式回复卡顿。

官方复用入口：[packages/ui/src/v4/conversationProjectionStore.ts:287](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/conversationProjectionStore.ts#L287)；[packages/ui/src/v4/conversationTurnRenderUnits.ts:505](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/conversationTurnRenderUnits.ts#L505)；[packages/ui/src/v4/ConversationTimeline.tsx:119](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/ConversationTimeline.tsx#L119)；[packages/ui/src/v4/conversationTimelineLiveTail.ts:59](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/conversationTimelineLiveTail.ts#L59)。其余函数与本地直接调用方见逐条sources。

- 长对话流式回复卡顿：官方分区store、renderUnits、liveTail及Timeline/TurnGroup/find/插件等消费者一组移植；保留lease/stale/accepted input/identity；剔除非必需ARMS/local-ttft。

验收：

- 输出等于全量基准
- 尾轮delta不重复派生历史
- loadOlder/rewind/find/插件卡/分屏
- 桌面continuous与Webreplayable

### 图片标注、整卡预览、文件定位与卡片刷新

预览负责人；3–5人日。

官网覆盖：图片预览标注并追加为附件；预览卡片主体点击打开；文件卡、正文链接、菜单定位Finder或资源管理器文件；产物卡片偶发不刷新。

官方复用入口：[packages/ui/src/image-preview-editor/composerTarget.ts:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/image-preview-editor/composerTarget.ts#L1)；[packages/ui/src/image-preview-editor/ImagePreviewSurface.tsx:302](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/image-preview-editor/ImagePreviewSurface.tsx#L302)；[packages/ui/src/v4/composer/useComposerAttachments.ts:711](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/v4/composer/useComposerAttachments.ts#L711)；[packages/ui/src/components/ai-elements/image-preview-dialog.tsx:422](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/components/ai-elements/image-preview-dialog.tsx#L422)。其余函数与本地直接调用方见逐条sources。

- 图片预览标注并追加为附件：新增官方editor目录、共享弹窗与附件hook注册；异步导出前捕获接收方；不整替Composer，不擅自更改侧栏图片预览。
- 预览卡片主体点击打开：仅移植renderCard(actions)与主体按钮、阻止冒泡，保留现有PPTX/Office和远端预览；不依赖file-open-apps/另存为。
- 文件卡、正文链接、菜单定位Finder或资源管理器文件：采用revealFileInFileManager复用finder/explorer(pathKind:file)，加卡片/正文/下拉入口，Linux失败回目录；保留WSL和远端隐藏边界。
- 产物卡片偶发不刷新：直接采用官方shouldResyncForStaleAuthority有界3次重试150/300/450ms和timer清理；保留reverted/Office/远端抑制，不依赖整卡点击或关联菜单。

验收：

- 标注导出附件不自动发送
- 导出中切会话不得串写
- 关闭Composer后拒绝追加
- 原图与复制下载缩放不退化
- 主体鼠标/Enter打开一次
- 菜单与右键不重复打开
- 禁用同步
- 正确来源与文件类型
- 本机/WSL选中文件一次
- 目录直接打开
- SSH/Docker/Web隐藏
- 纯网址无定位
- 中文空格路径
- stale后成功显示
- 最多初次+3次
- 普通错误不重试
- 切任务卸载不回写
- reverted立即隐藏
- 真实Agent末轮文件卡

### 下载识别、提交URL恢复与guest重绑

浏览器负责人；2–3人日。

官网覆盖：浏览器附件链接反复下载。

官方复用入口：[packages/ui/src/browser-use/UnifiedBrowserView.tsx:232](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/browser-use/UnifiedBrowserView.tsx#L232)；[packages/desktop/src/main/desktopWindowChrome.ts:376](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/desktopWindowChrome.ts#L376)；[packages/desktop/src/main/browserView/browserGuestManager.ts:4219](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/browserView/browserGuestManager.ts#L4219)；[packages/shared/src/channels.ts:443](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/shared/src/channels.ts#L443)。其余函数与本地直接调用方见逐条sources。

- 浏览器附件链接反复下载：整组移植will-download通道/平台/preload、下载ERR_FAILED分类、提交URL唯一写入、human tab rebind边界；保留本地popup sessionStorage和scope。

验收：

- 下载一次后切tab/恢复不重复
- 普通失败仍报错
- redirect/正常页面恢复
- popup继承保留
- 监听释放

### 插件全部更新、后台保留与Hub推荐启动区

Plugin UI负责人；2–3.5人日。

官网覆盖：插件后台页面保留上限；移除残留空白工具卡片；侧栏优先已安装插件；插件管理一键全部更新。

官方复用入口：[packages/ui/src/plugin-ui/app/pluginUiBackgroundRetention.ts:8](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/app/pluginUiBackgroundRetention.ts#L8)；[packages/ui/src/plugin-ui/adapters/pluginUiPageRegistry.ts:4](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/pluginUiPageRegistry.ts#L4)；[packages/ui/src/plugin-ui/adapters/pluginUiManagedPage.ts:122](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/pluginUiManagedPage.ts#L122)；[packages/ui/src/plugin-ui/adapters/usePluginUiToolCallModel.ts:207](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/ui/src/plugin-ui/adapters/usePluginUiToolCallModel.ts#L207)。其余函数与本地直接调用方见逐条sources。

- 插件后台页面保留上限：复用官方 retention 类及 registry/managedPage 的必要接线；保留 TCode clearNetworkPages、页面绑定和资源owner；实际依赖字段通过现有 plugin-ui bridge 扩展，禁止直接整体覆盖目录。
- 移除残留空白工具卡片：按官方能力握手→投影→视图的小块移植，不照抄新卡片装饰布局。ToolSearch仅当本地保留对应renderer路径时移植标题，不恢复工具搜索产品能力。
- 侧栏优先已安装插件：采用useUiPluginRecommendations、useRecommendedUiPlugins和Launcher条目；Hub客户端配置新增可选uiPluginRecommendations[{pluginId,surfaceId}]，来源仍Hub/内置目录，按真实安装状态和listSurfaces校验。已安装（含暂停）优先且组内稳定排序，安装/启用成功只刷新，不自动打开；保留通用任务/pane/identity失效与内部node-repl-host隐藏。
- 插件管理一键全部更新：先返回官方boolean结果，再移植updatePluginsSerially；用现有store Scope/identity与operationId适配guard，不新增已接纳更新状态所有者，不开启CDN。

验收：

- 可见页面不回收；后台页面超4且空闲30分钟可回收；运行中不被错误复用；再次打开可恢复；任务关闭释放。
- fullscreen-only、inline-only、未握手、侧栏接管、取消工具和无摘要SendMessage均有正确内容/回退；无空白壳。
- Hub推荐能显示可安装/启用/打开状态；已安装含暂停优先；无推荐保持原已安装可用入口；市场/配置失联不伪造安装成功；Scope变更旧操作不打开新会话；不请求官方CDN或遥测。
- 一项失败继续后续
- Scope切换中止
- 行内更新不重复
- Hub断连不伪报成功
- 内部插件/孤立来源保持既有边界

### 全部适用模型模板和能力规则

模型负责人；1–2人日。

官网覆盖：Kimi K3.1 Pro、MiniMax M3.1 Flash等模型配置。

官方复用入口：[config/provider/zcode-builtin.json:3](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/config/provider/zcode-builtin.json#L3)。其余函数与本地直接调用方见逐条sources。

- Kimi K3.1 Pro、MiniMax M3.1 Flash等模型配置：移植3c5→a9完整适用template/model rule/能力/别名增删，包括Kimi Code国内国际、MiniMax M Plan、Qwen Coding/Token Team、Tencent TokenHub、Volcengine、Stepfun、SiliconFlow、OpenCode Go及OpenAI/Anthropic/xAI/OpenRouter规则。沿本地schema、revision单调和Hub覆盖；排除仅官方账号/套餐身份路径，不按highspeed字符串误删第三方API模型。确认用户已选退役型号仍保持可识别历史或错误，不悄悄更换模型。

验收：

- 模型/别名/能力规则完整
- 旧配置和Hub托管不覆盖
- 未配置Key无请求
- 不恢复官方账号模板

### Electron44、平台图标/语言与最终包裁剪

构建负责人；5–8人日。

官网覆盖：Windows遮挡恢复显示；macOS包中英文语言资源丢失；安装包体积减小；Windows x64包混入不兼容组件；Windows默认应用打开部分文件失败；macOS部分应用图标空白；Electron 44、Chromium 152 与 macOS 13 最低系统要求。

官方复用入口：[packages/desktop/src/main/desktopWindowChrome.ts:269](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/src/main/desktopWindowChrome.ts#L269)；[packages/desktop/electron-builder.config.js:863](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/electron-builder.config.js#L863)；[packages/desktop/electron-builder.config.js:251](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/electron-builder.config.js#L251)；[packages/desktop/scripts/packaged-platform-dependency-prune.mjs:1](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/desktop/scripts/packaged-platform-dependency-prune.mjs#L1)。其余函数与本地直接调用方见逐条sources。

- Windows遮挡恢复显示：仅增加官方focus监听复用scheduleRepaint；不禁用全局硬件加速或新增恢复框架，去掉内部编号注释。
- macOS包中英文语言资源丢失：仅补mac.electronLanguages=['en','zh_CN']；不要求升级Electron44/macOS13；若另升Builder，连同afterExtract许可证路径适配。
- 安装包体积减小：采用官方构建期依赖排除和@babel/runtime反向包含规则，按本地锁定版本与升级版本分别核对真实包清单；保留固定资源、许可证、Agent和插件闭包。实施前/后同工具链产物比较，不用官方24MB代替本地数据。
- Windows x64包混入不兼容组件：采用官方os/cpu通用裁剪、staging回调、repack及旧unpacked清理，适配TCODE开关并在发布流程显式决定启用；保留本地Canvas/node-pty native policy。先检查当前产物，不把没有sharp依赖写成所有跨平台污染都不可能；兼容组件不可误删。
- Windows默认应用打开部分文件失败：本条不改现有默认打开代码；可做中文/空格/正斜杠定向回归。完整系统关联菜单属于另行选择的新能力，引入时带官方规范化和opaque ID验证。
- macOS部分应用图标空白：官方alpha检测、NSWorkspace异步32px渲染和Promise缓存最小hunk；保留TCode Windows AUMID及locator权限；不依赖file-open-apps或Electron44。
- Electron 44、Chromium 152 与 macOS 13 最低系统要求：规划同步官方Electron44.7.0/Builder26.17.0及读取package版本、许可证afterExtract等必要配套；保留Hub更新源、签名现状与零外联守卫。macOS13下限是停止支持旧系统的产品取舍，实施前单独确认；普通修复无须等此升级。

验收：

- focus触发有界重绘
- Windows遮挡Alt-Tab/通知
- show/resized仍有效
- 销毁不重绘
- mac最终包两类lproj存在
- 真实系统/视频控件文案
- Windows/Linux pak保持
- 同条件包前后清单和大小
- 必要runtime保留
- 安装启动与关键功能
- 无固定资源丢失
- 相容/不相容/无声明包夹具
- 嵌套依赖
- 旧unpacked清理
- 真实x64包检查与启动
- 保留当前规范化路径
- 不因修复强引入系统关联服务
- 透明触发回退
- 非透明不回退
- 并发缓存
- 失败可重试
- mac真实Books/应用
- Windows不退化
- 版本和运行时一致
- Windows命名管道预检及node-pty
- macOS最终包与支持下限
- Chromium/Electron零外联
- 安装升级数据保留

### 缓存EXDEV与组件缺失恢复调查

1.5–3人日仅覆盖已定位EXDEV及有界调查。尚未定位的组件丢失修复实现不在这个范围内得到保证；真实复现与机制查明后核定额外成本。

播种负责人；1.5–3人日。

官网覆盖：内置组件缺失时自动重建；容器官方插件缓存更新。

官方复用入口：[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:138](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L138)；[apps/zcode-cli/packages/bootstrap/src/app/official-plugin-runtime.ts:56](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/official-plugin-runtime.ts#L56)；[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:485](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L485)；[apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts:549](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/bootstrap/src/app/bundled-plugins.ts#L549)。其余函数与本地直接调用方见逐条sources。

- 内置组件缺失时自动重建：不把sourceManifest分支列为已确认必须移植；本次保留官方归因缺口。运行文件缺失是两边共同候选缺陷，后续若纳入应先按完整Agent集成确认，再决定是否需要补丁；不得将自写修复冒充官方现成修复。 真实Agent复现marker当前但运行文件缺失；若两端同缺陷则纳入必要补丁，注明不是已找到的官方修复。
- 容器官方插件缓存更新：直接移植官方EXDEV判定/marker优先删除/seed锁内替换/降级分支；保留本地官方市场、seed输入和suppression。此处代码内缓存删除是特定恢复机制，实施验收只碰隔离缓存。

验收：

- 损坏缓存可恢复，suppression/卸载不被重新启用；内网固定资源和HTTP MCP不被改成stdio；失败不覆盖原始原因。
- Linux容器overlay下层target更新成功；删除中断marker已移除，下次可重seed；promote失败只回退有效缓存、不伪造成功；Windows正常rename路径保持。

### 四办公插件、office-runtime与预览衔接

办公插件负责人；4–7人日。

官网覆盖：文档查看状态按会话隔离；办公文档 MCP 进程复用；子代理读取主会话已打开文档；文档查看按会话隔离与文档插件共用进程。

插件：documents；pdf；presentations；spreadsheets。

官方复用入口：[apps/zcode-cli/packages/office-runtime/src/adapters/server.ts:101](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/office-runtime/src/adapters/server.ts#L101)；[apps/zcode-cli/packages/office-runtime/src/app/documents.ts:275](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/office-runtime/src/app/documents.ts#L275)；[apps/zcode-cli/packages/documents-plugin/.zcode-plugin/plugin.json:24](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/documents-plugin/.zcode-plugin/plugin.json#L24)；[apps/zcode-cli/packages/pdf-plugin/.zcode-plugin/plugin.json:24](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/apps/zcode-cli/packages/pdf-plugin/.zcode-plugin/plugin.json#L24)。其余函数与本地直接调用方见逐条sources。

- 文档查看状态按会话隔离：引入官方四类文档插件及office-runtime、真实资源与构建入口；通过现有Hub插件分发和Plugin UI接入。按sessionOf(root_session_id优先)隔离文档、页码、选区，衔接已有Office/PPTX预览，不整文件覆盖本地预览。
- 办公文档 MCP 进程复用：采用官方四插件workspace隔离配置与pool策略，保留workspaceIdentity作为工作区键；文档状态必须先按根会话隔离，再启用共享进程；仅加载单插件时不强起全部进程。
- 子代理读取主会话已打开文档：采用官方MCP tools/call metadata的root_session_id和trace根会话传播及office-runtime消费者；不把任意第三方MCP强制归并为根会话。
- 文档查看按会话隔离与文档插件共用进程：见3.16.3“文档查看状态”“办公进程复用”“子代理已开文档”成组计划，避免重复实施。
- documents：完整引入0.2.1与office-runtime，保留document-skills兼容入口和离线修复
- pdf：完整引入0.2.2查看器+技能并保留本地离线渲染约束
- presentations：完整引入0.2.1查看器+技能并衔接已有预览
- spreadsheets：完整引入0.2.1查看器+技能，保留LibreOffice离线重算

验收：

- 两会话同文档/不同文档查看位置独立；多窗口不串状态；共享解析缓存；关闭一个会话不销毁另一个文档；真实离线文档可解析、搜索、定位、截图、引用。
- 同一工作区多个会话复用每插件MCP进程；不同身份即使cwd相同也不复用；会话状态独立；退出工作区能回收；记录实际进程数量和离线功能。
- 主会话打开文档后子代理可读取和定位同一文档；独立会话不可读取；无root_session_id的旧客户端回退session_id；子代理权限沿主会话既有策略。
- 与3.16.3文档会话隔离、共享进程、子代理根会话成组验收，成本不重复

### 官方Computer Use新输入、三修复与多光标

Computer Use负责人；4–7人日。

官网覆盖：Computer Use 新增多会话光标。

插件：computer-use。

官方复用入口：[docs/cua/producer/multi-session-cursor-overlay-spec.md:83 ## 4.](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/docs/cua/producer/multi-session-cursor-overlay-spec.md#L83)；[packages/zcode-cua/package.json:5 API-compatible placeholder](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/zcode-cua/package.json#L5)；[packages/zcode-cua/index.js:1 UNAVAILABLE_TEXT](https://github.com/zai-org/ZCode/blob/a9fe401eede6e6e5e01be9048679c206fe6f02d9/packages/zcode-cua/index.js#L1)。其余函数与本地直接调用方见逐条sources。

- Computer Use 新增多会话光标：采用官方新实物输入+三处本地修复，配套Electron44与session/窗口/光标生命周期；native不改，独立0.6.6候选，旧0.6.5原字节保留。
- computer-use：抽取官方0.6.5原始输入+本地三修复，TCode分发0.6.6候选，保留旧0.6.5字节

兼容分发：旧TCode0.0.17市场请求没有客户端版本，原Hub单版本覆盖并prune，因此仅增加minClient字段不足以防止旧端误装。Hub保留经完整ZIP校验的0.6.5和0.6.6，X-TCode-Plugin-Runtime头由宿主生成{appVersion,electronVersion,platform,arch}，仅向内网Hub市场发送并覆盖用户同名source header。缺失/畸形头保留0.6.5，明确非Windows x64不列CUA；0.0.18起且Electron44.7.0、win32/x64才选0.6.6。交付顺序保持先Hub0.2.1、再两份插件包、再桌面客户端；已有兼容/原生证据保留，本次不再追加CUA升级或功能复验，最终版未额外实测如实注明。操作说明见docs/computer-use-release.md。

验收：

- 真实native加载与三修复
- 多会话光标独立结束/取消/换窗
- authority与stale防护
- 升级DLL释放/旧会话恢复
- 默认禁用与零外联

### 其余内置插件内容与缺失源码恢复

内置插件负责人；2–4人日。

插件：browser-use；visualize；plugin-creator；skill-creator；zcode-guide；android-emulator；ios-simulator；restore-legacy-sessions。

- browser-use：同步适用文档、技能、bundle边界，保持独立浏览器与子代理/后端限制
- visualize：同步0.1.1适用内容，禁止新增公网CSP；保留固定vendor和Tweak
- plugin-creator：同步目标清单/schema/脚手架，保留本地更完整工具和测试
- skill-creator：不制造内容更新，保留来源并做新播种链回归
- zcode-guide：恢复真实内容并改TCode路径/配置/Hub事实
- android-emulator：恢复默认禁用插件，管理员提供离线SDK/JDK/Gradle，无启动时下载
- ios-simulator：恢复默认禁用macOS插件，Windows准确不可用
- restore-legacy-sessions：恢复技能和dry-run，按TCode历史存储契约适配，真实迁移需用户选择

### Hub十二项离线插件兼容

既有兼容实现、独立适配包、用户数据及已有证据保留；九Craft新包制品与旧同版本原字节分别归档。原计划中的安装→导入/编辑/保存重开→维护矩阵不再作为当前执行要求，所有Craft功能复验按用户最新纠正停止。PDF/Sound/Excalidraw/Developer Kit只保已有安装/打开记录，Design/CAD/Video不测；未验部分列后续，不写通过。不重建同版本包，不访问npm/PyPI/CDN或借开发机运行时。

Hub插件负责人；1–2人日。

### 本轮排除：Image Search与Sites

用户已明确排除两组，不进入本轮实现、成本或完成标准。Image Search原方案需供应商API和凭据（原估2–4人日）；Sites官方含静态、Node24、Python3.12完整运行契约（原估18–30人日，arm64等效另3–5），并非仅静态托管。这些是来源能力边界，当前不建立相应Hub服务或空插件入口。

### 运行目录安全迁移与现行引用

已在整体方案和根AGENTS四处文本获批后，于正式产品代码实施前的静止窗口完成。旧根不存在、内部junction已重定向，外部/相对链接保留；后续统一写新根，不安排第二次改根。精确证据见.agent-runtime/upstream-sync-3.17.2-analysis/review-20261104/migration-validation.json。

迁移负责人；0.5–1.5人日。

### 集中还原、真实PC和最终产物验收

依赖本轮全部适用实现组完成。环境、机器与夹具准备可提前，最终检查/真实包验收不得提前写成完成。各组已有定向验证，本组仅覆盖最终集成、隔离源码还原、安装升级重启恢复和零外联，不重复全仓测试。

集成验收负责人；4–7人日。

## 状态所有权与事件顺序

```mermaid
sequenceDiagram
  participant UI as 草稿与Composer
  participant Host as 目标窗口Host/路由
  participant Inbox as CLI CommandInbox
  participant Run as Runtime与资源owner
  participant Store as SessionStore/TaskIndexRepo
  participant View as 桌面/Web投影
  UI->>UI: 捕获pane、workspaceIdentity、remoteSessionId、generation
  UI->>Host: 冻结目标和输入配置
  Host->>Host: owner/lease与目标连接校验
  Host->>Inbox: 同一commandId串行admission
  Inbox-->>UI: accepted/duplicate，按原草稿结算
  Inbox->>Run: 所属session执行
  Run->>Store: 按唯一owner提交持久事实
  Store-->>View: session/task事件与投影
  View-->>UI: desktop-continuous实时或Web可重放恢复
```

```mermaid
flowchart TD
  A[停止接纳新资源/撤销旧世代] --> B[Runtime close等待已归属工作]
  B --> C[子代理/工作流关闭并等待清理]
  B --> D[取消所属MCP调用/释放lease]
  D --> E[node_repl账本结算/worker与broker回收]
  E --> F[CUA helper调用与命名管道回收]
  F --> G[维护owner在无共享lease后释放DLL]
  C --> H[退役完成后删除/重建资源]
  G --> H
```

共享MCP进程/helper不得因一个会话关闭误杀其他会话；图中释放必须经过既有引用/lease及维护owner，不是每个Runtime直接卸载全局native。草稿App继续复用既有prewarm acquire/wait/retain，同session首发持久化提升，不提前登记任务或发送占位消息；无session父行的完全访问只应用内存权限，首发再按当前配置持久化。

## 共享文件和最多三个实施负责人

主代理负责计划、协调、复核与最终验收；最多三个实施负责人并行，合计不超过4 slots。角色是职责，可以由同一代理串行承担多个工作组，不为39个费用组启动39个代理。

| 实施负责人           | 独立负责区域                                                                 | 必须串行整合的共享区域                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 会话/MCP/权限负责人  | CLI/runtime/contracts、权限、上下文、MCP、存储原子写入                       | agent-runtime/subagent/create-app/server-operations/command-inbox/schema/result-serialization及共享协议                    |
| UI/项目/浏览器负责人 | Composer、timeline、项目管理、预览、连接列表、浏览器                         | SessionPane/ConversationComposer/ProjectionStore/ProjectDirectoryProvider/Root/UnifiedBrowserView/platform与preload UI接线 |
| 构建/插件/Hub负责人  | Electron/native固定输入、办公/其余插件、Hub推荐（Sites排除）、打包与迁移准备 | builder/source-assets、node-repl宿主与前两位确定接口后交同一owner合并；迁移动作串行                                        |

- 同一subagent.ts及agent-runtime.ts仅运行时负责人实施，权限负责人提交受控hunk交其整合；不得两个代理写同文件。
- schema.ts集中由MCP/信任/Hook共用owner整合，先合scope/isolation/onError一次，后跑config夹具。
- create-app.ts集中装配owner，quota/fallback/subagent admission/lifecycle均交清晰接口hunk，不能各自覆盖。
- server-operations.ts、queue.ts和共享protocol/contracts由协议负责人实施，保留identity/owner lease/stale-run与两种delivery。
- result-serialization/call-runner/hook-flow/Bash输出由工具执行负责人串行整合，读权限自动恢复则通过permission-flow公开接口。
- 可以只读/隔离测试并行：automatic-git、remote-backend、browser-local、remote-list；产品写入共享文件仍依赖归并。
- 整体方案先更新spec，按包实施；定向验证后集中跑pnpm typecheck/pnpm lint/architecture及相关产物验证，不能每包重跑全仓。
- SessionPane/Composer由UI负责人统一整合草稿App、权限同步、性能与identity；禁止不同功能整文件覆盖。
- 项目服务/TaskIndexRepo/CLI清理接口先确定再并行UI，原子查建/删除继承/永久清理只保留一条写入路径。
- Browser Main/typed channels/preload/UI由浏览器owner整合HTML边界与下载恢复，保留popup sessionStorage定制。
- 运行根迁移已在获批静止窗口完成，移动和链接修复串行；所有负责人现统一写新根。

运行根迁移已完成；各组先补对应spec与失败用例，再按基础权限/存储/配置 → 生命周期/共享协议 → MCP/草稿App/插件 → UI/数据同步/项目 → 原生/最终包。独立小块可并行，先后不删减最终范围；获批普通步骤不重复请示。

## 明确边界、等价项与证据缺口

- **复制官方登录链接：** 不适用。保留 API Key 入口，不恢复官方账号/OAuth。
- **内置组件缺失时自动重建：** 证据缺口，保留调查与验收。不把sourceManifest分支列为已确认必须移植；本次保留官方归因缺口。运行文件缺失是两边共同候选缺陷，后续若纳入应先按完整Agent集成确认，再决定是否需要补丁；不得将自写修复冒充官方现成修复。 真实Agent复现marker当前但运行文件缺失；若两端同缺陷则纳入必要补丁，注明不是已找到的官方修复。
- **远程发送延迟优化：** 官方Source身份缓存根因不适用；保留发送时序回归。不引入Source Server/alias表只为套缓存；保留现有发送冻结/CommandInbox。远程回归记录回车到pending/ACK，只纳入本地被真实证实的额外等待。
- **远程目录失败保留本地项目：** 已有等价覆盖，纳入回归。保留TCode当前ProjectDirectoryProvider，不整体替换官方统一树。与远端修复包复用一个失败隔离交互验收。
- **重启恢复会话保留附加目录：** 已有等价覆盖，纳入回归。保持TCode执行目录快照不可随项目编辑漂移；与并发持久化修复共同回归，避免误将行覆盖问题归为目录解析缺失。
- **远程设备菜单支持停止、重启远端服务：** 不适用。不移植官方常驻服务停止/重启动作。保持当前连接断开/重连和自有runtime释放，不把disconnect更名停止服务，不引入SourceServer/RemoteHost。
- **新增 MCP 配置界面（草稿版）：** 官网名称未唯一归因；已证草稿App和MCP设置改进纳入。不把已有配置表单或草稿App硬称此条唯一实现。已证草稿MCP App完整接线、retain、授权/首发提升纳入；诊断/信任/作用域配置改进分别采用。
- **错峰套餐到期后不再自动续费：** 不适用。不恢复offPeak任务、套餐或凭据逻辑；保留历史读取和offPeakInert守卫。
- **微信自动化任务结果推送：** 不适用；官方修复归因仍有缺口。不恢复微信外联。保留官方映射缺口：weixinProvider、weixinChannelRuntime、groupResultDelivery、cronBotDelivery、cronRunLifecycle在3c5→a60→a9无源码变化；基线已使用/sendmessage/context_token。
- **收紧 MCP 设置检测权限，仅限已注册的工作区：** 不适用。不恢复官方身份头/账号/Source Server为修复制造前置；保留fail closed和守卫。通用client目标登记若为其它已确认归属修复必需，可仅移植无敏感官方分支的路由约束，不把官方成功鉴权验收加入本地。
- **Windows默认应用打开部分文件失败：** 本地现有默认打开等价，新增关联体系时带入官方修复。本条不改现有默认打开代码；可做中文/空格/正斜杠定向回归。完整系统关联菜单属于另行选择的新能力，引入时带官方规范化和opaque ID验证。

官网无进展说自动结束但官方代码仅hint，实施采用真实机制并如实标注；不新增自写硬停。MCP草稿名称与组件缺失的候选/发布包有界抽样详见sources，不无边界反编译。现有等价项仍验收指定正常/失败路径。

## 已完成迁移与AGENTS批准文本

迁移已完成：旧根不存在、新根存在，实际更新64个跟踪文件。迁移前73个候选引用的分类保留在sources.migration.inventory，候选数不等于实际修改数。149个内部junction已重定向，58个外部、2个相对链接及1个特殊socket保留，未发现链接失败；source-assets、10执行入口语法、新旧QA路径拒绝检查均有migration-validation.json证据。历史计划、日志、provenance、归档和已发包字节保留，通过路径映射定位。以下为本次已执行的边界和回退约束，不安排第二次迁移。

1. 移动前核绝对源/目标均在本项目、Git差异、占用、最新产物与回退包。并存/碰撞停止，不合并覆盖，不终止无关进程。
2. 不跟随ReparsePoint列清单；链接另记Attributes/LinkType/原始Target/解析目标。内部绝对目标映射至新根核实后逐项重建，相对链接重解析，外部绝对目标不变。所有权不明或缺失目标不可确认可再生时暂停该项，无法隔离就暂停整体移动。
3. 先加新根忽略并保留旧忽略，改获批现行引用，在同一PowerShell上下文用LiteralPath同卷整体重命名；不递归删除或跨shell拼命令。
4. node_modules/.pnpm/store关联按原锁和固定离线工具链还原；输入不足标失效待还原，不联网补包。缓存由工具失效重建，不手改索引或历史记录，清理仍遵本任务授权。
5. source-assets锁门禁同时拒绝旧/新QA路径，正式固定输入留dependencies。逐项核所有已记录链接/产物，再实际运行受影响入口。回退先确认无独有新写入，恢复本次引用与链接映射，不覆盖新对象。

以下四处项目AGENTS替换文本已获批并随一次性迁移实施，仅记录批准范围和原文对照，不再次请求审批，不改全局或CLI指令：

### AGENTS.md第46行：运行目录规则

原文：

```text
- 还原规则见 `scripts/source-assets.spec.md`。Git 必须包含构建、内置插件及完整包契约测试所需的固定资源；`.codex-runtime` 只存可再生工具链、缓存、解包、测试数据、日志和产物，不作为产品依赖来源，不整目录提交。新设备不应复制其他机器的运行目录。
```

已批准替换：

```text
- 还原规则见 `scripts/source-assets.spec.md`。Git 必须包含构建、内置插件及完整包契约测试所需的固定资源；`.agent-runtime` 只存可再生工具链、缓存、解包、测试数据、日志和产物，不作为产品依赖来源，不整目录提交。新设备不应复制其他机器的运行目录。
```

### AGENTS.md第48行：运行目录规则

原文：

```text
- Computer Use 是 Hub 独立分发的 Windows x64 插件，不随桌面首装自动捆绑。`apps/tcode-cli/dependencies/computer-use` 中，原版最小输入用于重建，完整分发基线用于真实安装／升级契约，两者不能混用或以虚假原生文件替代。打包默认使用 Git 固定输入，保留显式 `--source`；测试默认使用固定分发包，不选择 `.codex-runtime` 中的“最新”包。构建和发布见 `docs/computer-use-release.md`。
```

已批准替换：

```text
- Computer Use 是 Hub 独立分发的 Windows x64 插件，不随桌面首装自动捆绑。`apps/tcode-cli/dependencies/computer-use` 中，原版最小输入用于重建，完整分发基线用于真实安装／升级契约，两者不能混用或以虚假原生文件替代。打包默认使用 Git 固定输入，保留显式 `--source`；测试默认使用固定分发包，不选择 `.agent-runtime` 中的“最新”包。构建和发布见 `docs/computer-use-release.md`。
```

### AGENTS.md第54行：运行目录规则

原文：

```text
- `pnpm-lock.yaml` 不登记 `.codex-runtime` 的临时 QA 工程。bootstrap 使用 `--frozen-lockfile`，还原环境时不重选依赖版本；确需调整依赖时显式安装并审核产品锁文件变更。
```

已批准替换：

```text
- `pnpm-lock.yaml` 不登记 `.agent-runtime` 的临时 QA 工程；固定资源门禁同时拒绝遗留 `.codex-runtime` 的 QA 工程路径。bootstrap 使用 `--frozen-lockfile`，还原环境时不重选依赖版本；确需调整依赖时显式安装并审核产品锁文件变更。
```

### AGENTS.md第70行：运行目录规则

原文：

```text
- Hub 是单进程内网服务，客户端接口与更新源无需登录，管理页由 `HUB_ADMIN_TOKEN` 保护；提供内网模型使用统计，不提供外部遥测和访问审计接口。行为与接口先改 `hub.spec.md` 再实现，客户端与 Hub 的契约用客户端契约测试固定；任务要求的新增测试放在 `.codex-runtime`。
```

已批准替换：

```text
- Hub 是单进程内网服务，客户端接口与更新源无需登录，管理页由 `HUB_ADMIN_TOKEN` 保护；提供内网模型使用统计，不提供外部遥测和访问审计接口。行为与接口先改 `hub.spec.md` 再实现，客户端与 Hub 的契约用客户端契约测试固定；任务要求的新增测试放在 `.agent-runtime`。
```

## 文档同步与验收标准

**当前仅按用户17项反馈及最新纠正收尾。此前自列“原保留”不等于用户确认，Word/Grid/Photo冷恢复保存、Vector编辑保存及全部Craft功能复验已停止；Browser/CUA不再追加功能检查。** 本文较早的功能要求、成本与完整矩阵保留为原计划，不是当前执行授权。当前三项收尾、后续未验和已有证据见[本轮验收范围与后续工作](upstream-sync-3.17.2.follow-up.md)，机器清单见[已批准验收范围](../.agent-runtime/upstream-sync-3.17.2/qa/approved-validation-scope.json)。延期不是通过，不删除功能、固定资源、测试源或已有结果。

- 修正`docs/development.md:303–304`现行上游同步说明：不再称0.0.6且无同步经历，按当前固定快照/按功能移植与已存在的验收记录陈述，不复制旧初始化统计，不为此全库审计。更新本轮涉及接口/配置/数据含义/部署与验收文档。
- 初始freshness通过，初始typecheck/lint因工具缺失未进入代码诊断；之后原锁依赖已还原。阶段正式pnpm typecheck曾进入canOpenLocalFiles等真实合同诊断，均按调用链修正；当前第七轮正式根类型图与完整Desktop图均退出0，changed架构0/0/0。最终PC与产物验收仍待执行。Lint、格式、架构和最终全图检查由主线程集中运行，旧通过只支持其当时范围，不覆盖后续新增代码。
- 已有代码、软件、原生和产物检查按实际版本/范围复用，原失败及未验事实保留。不为补账本、诊断或原矩阵新增功能测试，也不重新构建、重跑全仓检查。
- 当前PC只在一个正常窗口做一次项目移除/撤销，以及文件树/未读/托盘/帮助/模型模板合并10–15分钟巡检，不制造失败；最终安装版Hub用量仅一次接线，不补异常组合。
- Word/Grid/Photo冷恢复保存、Vector基础编辑保存、所有其它Craft功能复验均转后续；PDF/Sound/Excalidraw/Developer Kit只保已有安装/打开入口和证据，Design/CAD/Video不测。Browser、CUA、Viewer、Restore和远端等复用已有结果，不再据此前自列“原保留”追加路径；最终版未额外实测如实注明。
- 现有隔离副本、静态门禁、构建和实际0.0.16→0.0.18升级/13插件证据整理归档，不再建立第二套环境或追加完整回退恢复。旧备份检查不冒充恢复实操，未做的功能不记通过。
- 仅整理已有基础网络证据，记录实际地址/捕获手段/中断和未覆盖，不新增网络测试。正常结束任务，并按备份/所有权条件恢复临时系统项、完成最终文档；不借清理扩大历史目录删除。telemetry固定false，未发现不写成不存在外联。

当前完成要求只涉及上述三项收尾、已有证据整理、正常结束和条件恢复及最终文档。原127项要求继续保留，延期/未验不等于通过，也不重新成为本轮新增门禁。历史运行目录大清理在发布后按授权处理；提交、推送、生产发布等仍只按其对应明确授权执行。
