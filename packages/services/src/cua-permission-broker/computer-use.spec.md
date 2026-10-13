# Windows Computer Use 与 Hub 插件

## 产品规则

- 正式支持 Windows x64，最低客户端版本为 TCode 0.0.11；插件通过默认内网 Hub 安装，不随客户端播种原生运行时。
- 插件身份固定为 `computer-use@tcode-hub`，安装后默认关闭。个人来源中的同名插件不自动获得电脑控制宿主接线。
- 默认关闭覆盖客户端界面使用的 CLI 安装命令，不仅是底层缓存安装；首次安装不写默认启用，更新或显式配置仍存在时的重新物化保留用户已有选择。完整卸载清理配置后的安装默认关闭。
- SDK、Computer Use 运行时、Windows helper、原生模块、文档、技能和必需依赖在一个 zip 内，安装与运行均不依赖 npm 或公网下载。
- 使用 ZCode 3.14.5 的 Windows 实现，原始组件版本为 0.6.3，首次 TCode 分发版本为 0.6.4；项目所有者已确认修复版为 0.6.5。TCode 仍为 0.0.11，Hub 源码仍为 0.1.0，不把适配版本伪写成原生模块的来源版本。
- 插件打包版本由独立 version 参数统一生成清单、运行时描述、来源声明和产物名称；默认使用已确认的 0.6.5。保留已发布 0.6.4 的记录，不能静默替换线上同版本包。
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
- 中文、多行与 Unicode 文本，元素与坐标点击、拖拽、滚动、选择文本、剪贴板与快捷键；前台输入限制和过期元素/截图错误必须符合原版行为。
- 停止与取消释放输入保持；helper 意外退出后按原版边界恢复，保留父进程退出与干净关闭证据。
- 干净 Windows Sandbox 安装 production 客户端，从真实 Hub 安装插件，使用内网 Qwen3.8-27B 对话完成真实 Windows 应用操作。
- 受控真实窗口补齐 API 场景，与常用 Windows 应用的闭环证据分别登记；不能把模型探测、源代码或模拟输出当作 Sandbox 通过。
- TCode 0.0.10 升级到 0.0.11，插件安装与更新独立于客户端版本；中英文、明暗主题和代表性缩放布局。
- 按零外联规格验证打包进程树，包含 helper；报告允许目标与未覆盖部分。

## 交付

MCP 交互页面同步的交叉规则：页面桥不能绕过当前 runtime generation 和 lease；维护暂停、更新、停用和卸载撤销对应页面能力，活跃调用的原维护门禁保留。共享 node_repl、窗口 transport、helper 真实退出确认和安装记录事务不被上游装配覆盖。页面旧请求或迟到响应不能重新启动旧 helper 或影响新插件实例。新增交叉测试和隔离桌面证据位于 .codex-runtime/upstream-sync。

TCode 0.0.11 正式安装包、Computer Use 0.6.5 zip、哈希、原版来源记录、发布与逐项验收记录；0.6.4 为首次发布的历史记录。临时脚本、测试数据、截图、日志和构建证据位于 .codex-runtime，凭据不进入源码或交付材料。
