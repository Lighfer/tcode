# Windows Computer Use 与 Hub 插件

## 产品规则

- 本轮交付支持 Windows x64 的 TCode 0.0.18 与 Electron 44.7.0，Computer Use 0.6.6 通过默认内网 Hub 独立安装，不随客户端播种原生运行时。保留旧客户端使用 0.6.5 的兼容分发；每个包按其描述中的最低客户端及 Electron 要求验证。
- 插件身份固定为 `computer-use@tcode-hub`，安装后默认关闭。个人来源中的同名插件不自动获得电脑控制宿主接线。
- 默认关闭覆盖客户端界面使用的 CLI 安装命令，不仅是底层缓存安装；首次安装不写默认启用，更新或显式配置仍存在时的重新物化保留用户已有选择。完整卸载清理配置后的安装默认关闭。
- SDK、Computer Use 运行时、Windows helper、原生模块、文档、技能和必需依赖在一个 zip 内，安装与运行均不依赖 npm 或公网下载。
- 历史分发源于 ZCode 3.14.5 的原始组件 0.6.3，TCode 首次分发为 0.6.4、后续修复为 0.6.5。本轮 0.6.6 使用固定的 ZCode 3.17.2 来源与独立适配记录；原版、兼容旧包和新包分别记录，不把适配版本伪写成原生模块的来源版本。
- 插件打包版本由独立 version 参数统一生成清单、运行时描述、来源声明和产物名称。本轮候选为 0.6.6；0.6.4、0.6.5 已发布记录和分发字节保留，不重建覆盖同版本包。
- 沿用原版命名管道、IPC v2、启动控制消息和 14 个 API。macOS PiP 不属于本次 Windows 功能承诺。
- 原版 Windows helper 未验证连接进程身份，未发送 authenticate 的请求也可能被接受。项目所有者已选择保持该行为；交付必须披露此限制，不将其描述为安全校验通过。
- request_access 只检查可用性，不能由模型授予权限。停止、取消、旧窗口与旧截图防护保持原版语义。
- 项目所有者已授权修复原版非零起点文本选择及过期元素引用，其余原版边界保持不变。Windows 元素操作前必须用原生 UI Automation 重新读取已观察窗口的当前树，并按原始 runtime ID 确认元素仍属于该窗口；不以名称、位置或缓存对象仍存在作为有效证据。元素已移除时在发送操作前返回 element_unavailable / action_sent=false。
- 文本选择使用 UTF-16 的 start / length 语义，覆盖非零起点、长度为零、中文、多行及代理对；不截断代理对。修复实现及新增产物单独记录原版与适配后哈希；不得把修改后的 helper 描述为字节一致原版。
- 项目所有者已批准随插件分发小型 Windows UI Automation 桥接程序。它负责文本选择及获准修复的粘贴确认；使用系统自带 .NET Framework / UI Automation，不在运行时下载依赖。桥接源代码、编译器版本及输出哈希进入来源记录。
- Windows paste(text) 先借用剪贴板，在操作派发后收到系统实际读取请求，再恢复此前内容；不得在 SendInput 返回后立即恢复，也不得用固定延迟代替读取确认。仅支持原版 Windows 的 text 格式。剪贴板被其他操作替换时拒绝覆盖新内容；取消、错误、父进程退出和正常结束均收尾。内部确认方式不改变 SDK 或 helper 的公开消息格式。

## 唯一所有者与接口

- 现有插件管理拥有安装记录、作用域、启用状态和有效版本。UI、输入框、Agent 与 Host 从同一个有效插件描述读取这些事实。
- 窗口 Local Host 拥有 helper 生命周期和世代。Main 只做进程调度与状态投影，不拥有会话业务状态。
- Computer Use 原版运行时拥有会话中的元素、截图、输入保持和停止状态；TCode 现有 node_repl 是唯一 MCP 宿主。
- 新增已安装 Computer Use 运行时描述，包含插件身份、版本、安装根目录、运行时入口和 helper 入口。描述只能从有效安装记录生成。
- 保留 ComputerUseRuntime 的 execute、closeSession、dispose；通过库入口恢复原版实现，品牌、环境变量和路径在适配层映射。
- 内置 node_repl 的可信配置必须识别有效 Hub Computer Use 身份，再从 CLI 捕获快照注入 broker；复制名称或环境变量的用户覆盖配置不得继承该资格。升级后同时核对已播种宿主的文件哈希，避免旧缓存遮蔽新入口。
- 恢复的公共模块必须同时可被 ESM 的 Desktop Host 和 CommonJS 的桌面 Agent 包加载；原版 CommonJS 所需的 require 只适配模块入口，不能依赖打包后不存在的 import.meta.url。正式打包前实际执行存储准备 Worker，避免模块加载错误阻断全局启动。
- 已安装运行时的解析验证物理路径、文件哈希、Windows x64 与 Electron 版本。损坏包明确不可用，不能退回开发目录或静默下载。
- 客户端版本事实只有一个来源：Main 经受控 `TCODE_APP_VERSION` 注入 Host 与 Agent。Host 的有效运行时解析（插件更新、启用及 helper 装配共用）、CLI 产品 helper 入口与 Windows 产品解析在调用方未显式传入时都读取该值，显式参数优先；不得各自回落到旧版本常量。事实缺失时只按旧常量 0.0.11 判断，因此最低客户端为 0.0.18 的 0.6.6 在缺事实或低于 0.0.18 时明确拒绝并记录原因，0.6.5 不受影响。
- 有效运行时的解析只有一条路径，由窗口 Local Host 持有：helper 装配与设置页状态查询共用它，不另写校验副本，也不靠匹配提示文本归类失败。解析失败必须带稳定原因码，见「运行时状态与失败原因」。
- 设置页只读取 Host 经既有 Computer Use 服务提供的状态投影，不自行校验插件包，也不保存第二份事实；投影不含本机路径、安装根目录和异常栈。

```mermaid
flowchart LR
  hub[Hub 包与目录] --> plugins[插件管理：安装与启用]
  plugins --> host[Local Host：helper 世代]
  plugins --> agent[Agent：有效插件与会话上下文]
  agent --> repl[现有 node_repl]
  repl --> runtime[原版 Computer Use 运行时]
  runtime --> helper[原版命名管道与 helper]
  host --> helper
  helper --> native[Windows 原生模块]
  native --> runtime
  runtime --> ui[工具结果与操作状态]
```

## 生命周期与隔离

Windows Desktop 展示电脑控制设置及用户显式打开的输入框入口。设置导航的通用隐藏清单不得覆盖 Windows 平台的可用入口；普通 Web、远程环境、Linux 和本次未交付的 macOS 入口继续保持既有边界。

Windows 原生模块由 helper 进程加载，更新或卸载插件前必须在无活跃电脑控制任务的边界释放 helper，随后由现有插件服务完成目录事务。操作失败时保留旧安装记录，下一次需求边界重新校验并装配；不得在原生文件仍被占用时强行覆盖。

共享 node_repl 的截图处理也会加载插件目录中的图像处理 DLL。修改包目录前，Host 必须通过严格的维护请求让 CLI 的既有 MCP 连接池暂停 node_repl admission 并关闭其连接，等待宿主退出，再释放 helper 和执行插件事务；不能仅凭 helper 退出认定全部原生文件已释放。MCP 连接池保持为调用与连接的唯一所有者。活跃工具调用在关闭任何连接之前拒绝包变更；暂停期间拒绝新的连接和执行，不增加另一条任务队列。事务成功或失败都解除暂停，后续任务沿用既有 MCP 装配流程，Agent 和其他 MCP 不回收。

安装记录在资源删除成功后提交，删除失败不能先丢失记录；部分文件受环境影响时仍须明确报告包不可用，不将旧记录存在等同于资源完整。

目录维护关闭连接后，既有会话的 lease 保留连接配置来源。下一次工具调用由同一个 MCP 连接池重新获取连接，不能要求用户手动重连、另建会话或重建 Agent。bootstrap 在该边界沿用原会话的 workspace identity、配置作用域与可信内置宿主装配，读取当前插件启用状态及有效目录；只刷新连接资源，不改写会话已冻结的插件身份 catalog。配置解析期间再次发生维护时拒绝旧解析结果，避免使用过期版本；其他 MCP 不重新装配。

```mermaid
sequenceDiagram
  participant P as 插件管理服务
  participant H as 窗口 Local Host
  participant M as CLI MCP 连接池
  participant N as 共享 node_repl
  participant C as Windows helper
  participant F as CLI 插件目录事务
  P->>H: 请求插件变更并关闭新主 Agent admission
  H->>M: 暂停 node_repl，先检查活跃调用
  M->>N: 关闭连接并等待 stdio 进程退出
  M-->>H: 连接关闭完成
  H->>C: 释放 helper 并等待退出
  H-->>P: 运行时资源已释放
  P->>F: 安装、更新或卸载资源
  F-->>P: 资源处理与安装记录提交结果
  P->>H: 成功或失败均恢复运行边界
  H->>M: 恢复 node_repl admission
  H->>C: 按有效插件状态重新装配
  H-->>P: 释放新主 Agent admission
```

- 未安装或未启用时不注入 SDK 文档、不启动 helper，不产生电脑控制权限提示。
- 沿用插件有效作用域的解析顺序，身份 key 为 workspaceIdentity.trim() || workspacePath。
- 本地 Windows 主智能体可使用；子智能体、远端 workspace、独立 server 与不支持的平台保持现有隔离边界。
- 当前调用绑定开始时的安装版本和 helper 世代。升级在安全运行边界切换，新包失败时保留可用旧版本。
- Windows 的随机命名管道及宿主内部 authority 由窗口 Local Host 分配并保留到窗口关闭。停用、卸载及版本切换释放 helper 进程和原生文件，但不更换窗口内已被 Agent 捕获的 transport；新窗口分配独立 transport。
- 本机主 Agent 的私有启动快照可预留上述 transport，预留不表示 helper 已就绪，也不启动未启用的插件。插件管理进程、远端 workspace 不取得这组预留值。
- 显式启用及安装/更新事务完成后，等待原版 helper 启动与健康确认；V4 命令随后复用已有 Agent。旧 task 与 session 的创建、恢复解析保留 workspacePath、workspaceIdentity 及输入中的 remoteSessionId，即使没有显式 MCP 列表也不跳过需求边界。不得依靠重新创建 Agent 修复启用或重装后的连接。
- 已就绪 helper 异常退出时，由当前窗口的生命周期实例调用原版恢复流程；显式 stop、已关闭窗口及被替换的实例不得触发恢复，不新增周期探测。
- 原版宿主的生命周期判定以旧独立 Computer Use server 为入口；TCode 适配层仅使用内部候选触发该流程，客户端仍只有共享 node_repl，不向实际 MCP 列表添加第二个 server，不给用户配置补发凭据。
- 解析过程中若安装版本或宿主世代已变化，本次任务明确失败并允许重试，不能继续采用旧装配结果。
- helper 启动先验证 transport_ready，再验证 ready 与 broker_info 的 exact pid；关闭必须观察到子进程退出，不能把发出 kill 当作已退出。
- 旧世代异步结果不得覆盖新世代状态；关闭、卸载和 Host 退出后不得因排队的旧启动而复活 helper。
- 保留 desktop-continuous 与 web-remote-replayable 的现有会话交付语义，不增加另一条 accepted 输入队列。

## 运行时状态与失败原因

Host 在既有 Computer Use 服务上提供只读查询 `getRuntimeStatus(workspacePath, workspaceIdentity?)`，返回本次有效运行时解析的投影：

| 状态        | 含义                                                                                                                 | 携带内容                               |
| ----------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| inactive    | 不适用或无需校验：非 Windows 本机、远端 workspace、独立 server、插件未安装或未启用、安装包缺失（缺失由插件管理展示） | 无                                     |
| ready       | 插件已启用，完整校验通过                                                                                             | 插件版本                               |
| unavailable | 插件已启用且安装包在位，但校验失败                                                                                   | 原因码与版本事实，不含本机路径和异常栈 |

- 查询只读：不启动、重启或停止 helper，不修改启用状态与安装记录，不触发下载或更新；每次查询重新解析，不做长期缓存，避免形成第二份状态。并发查询各自独立返回，由请求方丢弃过期结果。
- 读取插件列表本身失败（例如 CLI 暂不可用）不是校验失败，查询按错误返回，不伪造 unavailable。
- helper 装配遇到 unavailable 时保持既有行为（本次不装配，不影响其他能力），warn 日志同时记录原因码、说明和版本事实；装配与状态查询对同一安装必须得出同一结论。
- 原因码由校验处产生，说明文本只进入日志；界面按原因码选择本地化文案，未识别的原因码按 unknown 处理。

| 原因码                     | 触发条件                                                                               | 携带的版本事实                         |
| -------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------- |
| platform_unsupported       | 校验时发现不是 Windows x64                                                             | 无                                     |
| package_unavailable        | 安装目录、运行时清单或清单登记的文件不存在、无法读取                                   | 无                                     |
| package_invalid            | 安装目录不是目录、文件路径无效、越出安装目录或不是普通文件，插件描述无法解析或名称不符 | 无                                     |
| manifest_incompatible      | 运行时清单无法解析，或不符合当前契约                                                   | 无                                     |
| client_version_unsupported | 当前 TCode 版本低于包要求的最低客户端版本                                              | pluginVersion、minimumClientVersion    |
| electron_incompatible      | 当前 Electron 与包声明的版本不兼容                                                     | pluginVersion、requiredElectronVersion |
| integrity_failed           | 必需入口缺少完整性哈希，哈希格式无效或与文件内容不符                                   | 无                                     |
| version_mismatch           | 插件登记版本与安装包版本不一致，或插件描述与运行时清单版本不一致                       | 无                                     |
| unknown                    | 校验抛出未归类的错误                                                                   | 无                                     |

```mermaid
sequenceDiagram
  participant U as 设置页：电脑控制
  participant L as 窗口 Local Host
  participant P as 插件管理服务
  participant V as 已安装运行时校验
  Note over U: 触发：进入页面、工作区或插件版本变化、手动重新检测
  U->>L: getRuntimeStatus(工作区)
  L->>P: listPlugins(同一作用域)
  P-->>L: 有效插件事实
  alt 非 Windows 本机、插件未安装、未启用或包缺失
    L-->>U: inactive
  else 已启用且安装包在位
    L->>V: 校验目录、客户端版本、Electron、文件完整性、版本一致性
    V-->>L: 运行时描述，或带原因码的失败
    L-->>U: ready(插件版本) 或 unavailable(原因码、版本事实)
  end
  Note over U: 仅采用最后一次请求的结果；过期请求与页面卸载后的返回丢弃
```

## Windows 光标会话收尾

Windows desktop-local 使用当前窗口现有 helper 的父子 IPC 投递原 CLI 会话生命周期事件，不使用临时开放的 Windows permission broker 增加控制接口，不启用 macOS PiP。原事件的 sessionId、turnId、eventId、sequenceNumber 必须原样贯穿；用户取消依据实际 TurnComplete(resultType=cancelled)，不能以自然淡出或按钮点击当终态证明。

PiP 事件没能送达时的日志级别按事件性质区分：窗口焦点变化由用户切换窗口触发，频率不受会话生命周期约束；服务未启用（没有安装或没有开启电脑控制）是配置状态而不是投递故障。这两类丢弃只写 debug，生产日志不落盘；其余生命周期事件每轮只有常数条，丢失会让 PiP 停在上一轮的完成态，仍保留 warn 和原因码。`cuaPipSessionService.test.ts` 覆盖未启用与凭据不可用两种情形。

旧 sideband schema 严格拒绝未知字段。支持新 schema 的本地 ProcessManager 在最终子进程环境覆盖单一解析能力 `TCODE_CUA_TERMINATION_REASON_SUPPORTED=1`，用户命令环境不能改写它；远端未明确接入则清空。新 CLI 只有显式能力为 1 才给原 turn-completed 附可选 completed/cancelled 原因，缺省继续旧消息形状。此能力只说明消费方解析支持，不是权限、平台或包身份凭据。tracker 保持 PiP 二值 outcome，取消/失败/关闭原因通过独立第三 metadata 交给 Windows IPC，不改变 Mac 事件 schema。

当前 helper 的 Generation、child、stop epoch 是传输唯一所有者。事件不能触发启动或重启；无 helper 明确跳过，旧0.6.5未广告该能力则 unsupported。终态清理不能因插件刚禁用而跳过，A结束只隐藏A、关闭只移除A，不影响仍活跃的B。stop/exit使待回执失效，旧child回执不能提交给新代，也不重发终态。

helper 的私有IPC接受原三类会话事件及独立runtime-retired资源事实，委托已有会话协调器；不建立另一份会话状态，不在公开named pipe注册新方法。仅可信Windows入口在协调器没有active turn且lastTerminalTurnId不是该turn时接受原始turn-ended，写原turn tombstone并调用原ghost收尾；closed、重复、旧序号仍拒绝；不同active turn仅在同一次已确认原生派发归属匹配时可收尾。PiP presentation native函数调用必须为零，原native字节不变。

Runtime只读incarnation及creationOrdinal来自真实物理owner。Host tracker先核当前client/source，再把已确认的当前代交给Windows；本机isCurrentSource在同步发送前复核，闭包及creationOrdinal不进入wire。transport在同一Host中用单一递增bindingRevision保证绑定次序，不因tracker.clearWorkspaceKey/clearAll重置，不增加按session控制表。helper只在原sessions记录保存incarnation/revision/retired；首次绑定保留当前capture，同代绑定不重置seq，新明确代绑定仅重置JS协调状态与pending，不碰原生组。

全部所属资源实际释放成功后才发runtime-retired；物理退役只调用原ghostSessionTurnEnd隐藏当前逻辑组，不调用留下永久墓碑的ghostRemoveSession。退役后的同代turn/capture拒绝，新已确认代可在同一sessionId恢复；真正永久session-closed仍不可复活。关闭页签不代表资源退役，close失败也不得预发成功清理事实。永久删除的真实producer与原始seq另行验证，不以手造事件替代。

跨通道收尾必须依据同一次已准入原生请求的归属。真实 Runtime 的只读 runtimeIncarnationId 经 MCP 命名空间、REPL 主线程账本和 Computer Use runtime 白名单进入原 pip_session_context；Worker 或顶层元数据自报值不采信。helper 在原请求 AsyncLocalStorage scope 保留 session/turn/inc，在 capture 已提交及原 GHOST_SESSION_SCOPED_METHODS 派发边界写原 sessions 记录的 nativeRequestOwner；该事实不是成功回执或准入权限，不切换生命周期 owner，不增加 Map。旧 turn-started 不能覆盖它，首次/新代 binding 也保留它。Windows 私有 turn-ended 只有同 inc 同 turn 才调用原 hide；runtime-retired 只有同 inc 才 hide，与最后业务回合是否使用 CUA 无关。无动作或缺失可确认 inc 时保守不执行跨代 hide；真正 closed 仍永久 remove。Mac 默认路径不改。复用旧 capture ref 直接 move 必须记录当前上下文；同步拒绝/异步失败也保留已派发事实，由本新回合真实终态完成清理，不依赖迟到旧 hide。

验收覆盖真实产品默认fork IPC、同child关联回执、无helper零启动、旧包unsupported、关闭后pending拒绝、旧回执不重发、A/B和禁用后清理、原取消原因、冷终态/重复/乱序，以及Terra对新完整候选的真实SDK和产品事件路径。SDK/helper改动必须重建未发布0.6.6 fixed next，原发布0.6.5不可重写。

## 验收场景

```mermaid
sequenceDiagram
  participant U as 插件设置
  participant P as 插件服务
  participant L as 窗口 Local Host
  participant H as Windows helper
  participant A as 已有 Agent / node_repl
  Note over L,A: 窗口 transport 在 Agent 私有快照中保持稳定
  U->>P: 启用或更新插件
  P->>L: 修改目录前释放原生进程
  L->>H: 停止旧世代
  H-->>L: 确认退出
  P->>P: 提交安装与启用事实
  P->>L: 事务收尾，读取有效版本
  L->>H: 使用窗口 transport 启动当前版本
  H-->>L: transport_ready / ready / broker_info
  L-->>P: 健康确认
  P-->>U: 展示当前插件事实
  A->>H: 使用同一 transport 执行新请求
  H-->>A: 当前世代结果
```

- 全部 14 个 API：list_apps、list_windows、get_app_state、left_click、scroll、left_click_drag、type、set_value、select_text、key、perform_action、paste、request_access、stop_computer_control。
- 原版 SDK 通过 TCode node_repl 调用，图像、应用身份与工具结果可正确投影；Browser Use 同时启用时仍只有一个 node_repl。
- Hub 发布、下载 SHA-256、真实客户端安装、默认关闭、显式启用、停用、更新、卸载、重装及重启恢复。
- 完整包独立更新在隔离 Hub 中以测试版本验证；下载包篡改时保留旧安装记录与可用目录，正确新包提交后保留用户启用选择及首次安装时间。测试版本不得发布到正式目录。
- 错误路径、缺失或篡改模块、架构或 Electron 不兼容、同名个人插件、远端 identity、子智能体均不能错误接线。
- 客户端版本门禁：Host 内 `TCODE_APP_VERSION=0.0.18` 时，默认产品解析链对已安装的 0.6.6 返回有效运行时并启动 helper；版本为 0.0.17 或缺失时拒绝，0.6.5 在缺失时仍可用；显式参数优先于环境值。该场景用不显式传入 clientVersion 的回归测试固定，并在真实客户端中从 0.6.5 更新到 0.6.6 后核对 helper 已启动，不能只用显式传参的契约测试代替。
- 运行时状态投影：已启用且通过校验返回 ready 与插件版本；`TCODE_APP_VERSION=0.0.17` 时 0.6.6 返回 client_version_unsupported（含 pluginVersion 与 minimumClientVersion）；篡改任一已登记文件返回 integrity_failed，移除运行时清单或登记的文件返回 package_unavailable，Electron 或登记版本不符分别返回 electron_incompatible、version_mismatch；未启用、未安装、包缺失、远端 workspace、非 Windows 与非 desktop-local 返回 inactive；读取插件列表失败按错误返回。装配路径对同一失败仍不装配，并记录同一原因码。
- 设置页失败原因：在隔离桌面中安装并启用 0.6.6 后，分别把已安装副本的最低客户端提高到高于当前版本、篡改一个登记文件，设置页「电脑控制」显示对应原因与重新检测按钮；恢复后重新检测或重新进入页面，提示消失；停用插件时不显示。单元测试不能代替这条真实界面验收。
- 中文、多行与 Unicode 文本，元素与坐标点击、拖拽、滚动、选择文本、剪贴板与快捷键；前台输入限制和过期元素/截图错误必须符合原版行为。
- 停止与取消释放输入保持；helper 意外退出后按原版边界恢复，保留父进程退出与干净关闭证据。
- 在已授权的 Windows x64 宿主隔离目录安装 production 候选，从隔离 Hub 通过真实客户端安装插件，并验证实际打包 Agent 的请求与宿主事实。Windows Sandbox 不是本轮前置条件，未运行时明确记为未覆盖。
- 受控真实窗口补齐上述 API 场景，与实际模型驱动的 Windows 应用操作分别登记；原生测试、模拟响应和模型探测不能冒充最终安装包验收。未执行的实质路径保留为待验。
- 验证现有稳定客户端升级到 TCode 0.0.18 的数据保留与重启；插件安装、更新和旧 0.6.5 分发兼容独立于客户端升级。界面验收限中文 PC 与代表性窗口尺寸，不新增语言、主题或移动设备矩阵。
- 按零外联规格验证打包进程树，包含 helper；报告允许目标与未覆盖部分。

## 交付

Windows Helper 参数只从完整校验后的插件描述派生：0.6.6 及之后的版本（按语义版本比较不低于 0.6.6，如 0.6.7）追加 `--ghost-cursor-overlay`，0.6.5 及更早保持原参数；插件版本不是合法语义版本时不追加。默认产品解析链从既有受控 `TCODE_APP_VERSION` 获取客户端版本，不能退回旧版本常量而误拒绝有效安装；显式解析参数仍优先。完整包验证与客户端支持检查成功后才启动 Helper。

MCP 交互页面同步的交叉规则：页面桥不能绕过当前 runtime generation 和 lease；维护暂停、更新、停用和卸载撤销对应页面能力，活跃调用的原维护门禁保留。共享 node_repl、窗口 transport、helper 真实退出确认和安装记录事务不被上游装配覆盖。页面旧请求或迟到响应不能重新启动旧 helper 或影响新插件实例。新增交叉测试和隔离桌面证据位于 .agent-runtime/upstream-sync。

本轮交付 TCode 0.0.18 production 安装包、Computer Use 0.6.6 ZIP、来源与适配记录，以及逐项真实验收结果；0.6.4、0.6.5 属于保留的历史分发记录。最终安装、升级、重启、数据保留及零外联检查没有证据时不得标为通过。临时脚本、测试数据、截图、日志和构建证据位于 .agent-runtime/upstream-sync-3.17.2，凭据不进入源码或交付材料。

## 0.6.7 修复轮

0.6.6 的分发字节保持不变；本轮的修复全部进入新版本 0.6.7，由 `scripts/computer-use/package-plugin.mjs` 从固定的原版输入重建。原版 `ax_native.node` 不修改。0.6.7 的 ZIP 已作为 `distributionRepair` 写入 Git 的固定分发基线，字节与 SHA-256 不再改变，后续修复使用新版本号；它不由本仓库登记到正式 Hub，发布另行授权。

行为规则：

- **失败归类。** 宿主工具层的失败是纯文本、没有 broker 错误码，原版 SDK 因此把全部失败归为 `INTERNAL`。0.6.7 的 SDK 只在没有可用错误码时按现行提示文案归类：应用无法解析（含 Windows 文案）为 `APP_NOT_FOUND`，多个窗口同名为 `AMBIGUOUS_APP`，无法置前为 `FOREGROUND_REQUIRED`，控制已停止为 `CONTROL_STOPPED`，元素索引越界为 `STALE_STATE`，过期元素为 `ELEMENT_UNAVAILABLE`，结果无法确认的失败为 `TIMEOUT`；进程号没有可读取的窗口树（Windows 文案）与应用无法解析同归 `APP_NOT_FOUND`，元素不可设置为 `NOT_SETTABLE`，动作未在元素上声明为 `ACTION_UNAVAILABLE`，不合法的按键名为 `INVALID_ARGUMENT`；认不出的失败仍是 `INTERNAL`，不猜测。`FOREGROUND_REQUIRED` 与文档一致，不建议重试。
- **参数错误码。** SDK 在请求发出之前对元素索引、坐标、目标类型、鼠标键、按键、滚动方向和文本类型做本地校验，原版一律抛 `INTERNAL`，模型无法区分“改参数”与真正的内部故障。0.6.7 把这些本地校验改为 `INVALID_ARGUMENT`，重试建议为 `never`（原样重发不会成功）。这是相对原版文档新增的错误码：原版错误码列表没有对应项，随包文档与技能必须补充该码的含义，不得让模型对一个文档里没有的码无从处理。
- **按文字选择的取值。** `selectText(索引, 文字)` 由 SDK 在元素的 `value` 上本地算出区间。原版注释写明 `value` 来自上一次观察，实现却只在绑定和 `elements()` 时缓存元素表，`getAXState()` 等观察不更新，在真实记事本上复现两类后果：绑定时为空的输入框（刚启动的记事本）写入文字后按文字选择，报 `NOT_SELECTABLE`“没有 value”，消息里的“重新观察”也无效；绑定后文字变了，则按旧文字算出区间，选中无关位置且不报错（新文字里的 `needle` 位于 [26, 32)，按旧值算出 [11, 17)，选中了 `er fir`）。0.6.7 的规则：每次观察（`getAXState`、`getAXStateAndScreenshot`、`getScreenshot`、`elements()`）都用该次结果的元素表替换缓存，与 helper 按“该应用最新一次观察”解析元素索引的口径一致，delta 与未变化的观察同样携带完整元素表；两次观察之间调用 `setValue`、`typeText`、`paste`、`pressKey` 后，缓存视为过期：请求成功、已发出但失败、结果无法确认，以及桥接层抛出而无法判断是否发出的异常，都登记；失败且确认没有发出（`actionSent` 为 `false`，例如元素不可设置、参数被 helper 拒绝）时文字没有变化，不登记，也不清除此前已有的登记。过期后按文字选择以 `STALE_STATE`（`actionSent` 为 `false`，`retry` 为 `"reobserve"`）拒绝，消息写明先 `getAXState()` 或 `await app.elements()`，也可改传 `{ start, length }`，区间形式不受影响。SDK 不自动补观察，也不拿写入的字符串当新文字：控件可能改写内容（真实记事本复测出现过一次，首次写入的 CRLF 被存成 LF，之后的写入保持 CRLF，原因未查清），与既有“不替模型决定观察什么”的约束一致。点击等其他动作若会改变文字，调用方仍须自行重新观察，随包文档如实写明。
- **后台选择文本不置前。** 对后台窗口的文本选择不再调用会激活并置前窗口的 UI Automation 焦点设置，只有目标窗口本来就在前台时才移动应用内焦点；选区仍由回读校验，无法确认按失败返回。
- **禁止操作 TCode 自己的窗口。** helper 在目标绑定处按进程可执行文件拒绝 TCode 自己的窗口，错误码为 `PERMISSION_DENIED`，没有设置开关。该规则不拦截不带目标的屏幕坐标输入，这一点写入随包文档。
- **品牌。** helper 显示名、Windows 提示文案以及权限与授权状态报告里的授权主体名称和说明文字，其中的产品名改为 TCode；报告里的 `bundle_id`（`dev.zcode.cua-helper`）和 `api_version`（`ZCodeComputerUseIPC-1`）是与原生模块、运行时约定的协议标识，保持原样；鼠标指示覆盖层窗口标题由原生模块绘制，保持上游名称。三处保持上游名称的内容都在随包文档说明。
- **后台输入与前台。** 上游文档“不抢用户焦点”“`event` 对后台应用直接拒绝”的表述按 macOS 成立，Windows 上不完全成立：对后台应用调用 `typeText`、`pressKey`、`paste` 时，helper 把目标窗口临时置前再恢复原前台窗口（在经典记事本上观察到约 0.4 至 0.6 秒），`strategy: "event"` 的动作在后台应用上也没有被 `FOREGROUND_REQUIRED` 拒绝，其间用户的键盘输入可能落到目标应用；后台 `paste` 在同一场景下返回过 `TIMEOUT`。这是已观察到的行为，本轮不改行为，只在随包文档与技能里如实说明，并建议不想打扰用户时优先使用元素索引动作（`setValue`、元素目标的 `click`、`performSecondaryAction`），它们不置前。
- **引导语句。** 随包文档和技能中的引导语句只信任 `TCODE_CUA_PLUGIN_ROOT`；缺失时说明插件未启用或在本对话开始之后才启用或停用，并提示新开对话，不再回落到其他插件的根目录而得到“Cannot find module”。
- **身份校验。** 原版 Windows helper 的连接身份校验临时关闭，原生模块没有可用的校验原语，TCode 一侧无法重新启用；风险保持并写入随包文档与设置页，不写成已校验。
- **系统文件对话框与写值。** 写入文件名后的实际保存名、读取耗时、写值后文档修改标记因应用而异，随包文档要求保存前重新观察并核对路径，覆盖确认选择“否”。

验收：

- 单元测试固定 SDK 归类（含 `INVALID_ARGUMENT` 与“不可设置”“动作未声明”“进程无窗口树”的真实文案）、参数本地校验的全部抛出点、helper 守卫、授权主体与报告说明的品牌行替换、文档引导语句与换行风格、后台输入与 `INVALID_ARGUMENT` 的补充说明、桥接源码的 `SetFocus` 保护；全部以原版输入的哈希为前提，锚点缺失或重复直接失败。
- 单元测试用假桥接运行适配后的 SDK：绑定时为空的输入框写入后观察再按文字选择得到正确区间；两次观察之间的 `setValue`、`typeText`、`paste`、`pressKey`（含结果无法确认的 `paste`、已发出但失败的写入、桥接层异常）之后按文字选择以 `STALE_STATE` 拒绝且不发出选择请求；确认没有发出的写入失败（`actionSent` 为 `false`）不登记过期，已有的登记也不被清除；`getAXState`、`getScreenshot`、`elements()` 刷新后恢复；区间形式与点击不受影响；delta 观察同样刷新。
- 真实记事本的前后台探针：后台选择文本前后前台窗口不变且选区正确，目标在前台时仍可选择。刚启动的记事本（绑定时为空）写入文字、观察后按文字选择，选区正确；写入后不观察即选择，被 `STALE_STATE` 拒绝且选区不变；对不可设置的元素 `setValue` 被拒绝（`actionSent` 为 `false`）之后，按文字选择不会因此被 `STALE_STATE` 拒绝。
- 候选包通过本机 Hub 安装到隔离客户端后，真实调用验证各类失败的错误码、TCode 自己窗口被拒绝、引导语句在插件停用时的提示。真实验证结果与未覆盖项登记在运行目录的修复进展报告。
