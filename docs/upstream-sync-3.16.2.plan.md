# ZCode 3.16.2 同步开发与测试计划

状态：已批准实现与自动化回归已完成，当前可执行的产物验证已结束，未覆盖项见验收记录，等待项目所有者审核。来源固定为 `3c5b227649371507ddc4eb46ac5133afe6db1cab`，TCode 分析基线为 `cb6d886d7202a8211df28d73412e076c177b3735`。已批准适用修复、六项独立能力，以及多目录项目、项目改名、按项目归档；远端常驻服务和工具搜索继续留在本轮范围之外。逐项结果与明确限制见 [实施与验收记录](./upstream-sync-3.16.2.validation.md)。

最新补充：项目所有者已确认按逻辑项目展示并启动工作流，同时补齐定时任务的项目选择与创建衔接；后续本轮技术取舍依据当前架构与证据自行裁决，不再逐项提问。实施先贯通工作流的选择、启动、提升、修订与运行历史，再贯通自动化定义、迁移、手动及调度消息与任务快照；各自定向验证后恢复全量验证。旧无项目入口与定义保持未归类。详细规则见 `packages/ui/src/settings/automation-projects.spec.md`。

详细依据见 [32 项更新与当前源码对照](./upstream-sync-3.16.2.analysis.md)。按下列已批准范围更新产品规格、补充测试文件、实现代码；全部获准实现完成后进行集中全面验证。发生失败时定位、修复、执行定向回归，再恢复尚未完成的完整验证。

## 已批准范围与待选边界

| 组合       | 内容                                                                                                                                            | 建议                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 适用缺陷   | F02/F03/F04/F10/F11/F13/F16/F17/F18、更新退出状态机、插件详情锁、工作流 Stop 错误冷却；F05/F07/F08/F09/F14/F15 与现有远程故障按真实回归结果修复 | 本轮必须处理已确认的同源缺陷，已有正确保护保留               |
| 独立新能力 | N03 通用模型/思考菜单、N06 Windows 未读提醒、N07 分享弹层和工作流/图片、N09 图片动作、N12 文件浏览标签、N13 MiMo 模板                           | 已批准本轮纳入                                               |
| 项目改造   | N01 多目录/改名、N04 按项目归档，以及新项目草稿、目录可用性、组织态迁移                                                                         | 已批准本轮纳入，与草稿、迁移和未读归属一起实现               |
| 远程改造   | N02 常驻服务、N05 设备管理及其身份、协议、部署与历史迁移                                                                                        | 已确定本轮不引入；仅修复现有架构适用问题                     |
| 工具搜索   | N14 完整 Native/Local/Off、CLI 参数、延迟调用、历史和 compact 恢复                                                                              | 已确定本轮不纳入                                             |
| 其他增强   | 工作流阻塞提醒、Bash 临时输出、全面板/浮动输入、办公插件拆分                                                                                    | 不默认混入；其中成立的实际缺陷按必要修复处理，新行为另行确认 |

不恢复官方 OAuth、团队套餐业务、加速卡、闲时派发、外部遥测、手机云端登录/设备服务和 Server 直连。MiMo Token Plan 是用户提供 Key 的接入模板，不属于前述官方账号业务；可纳入但不能自动启用或探测公网。

不预定 TCode 新版本号，不上传、发布或替换生产安装；若需正式发版，再由项目所有者确定版本及交付平台。

项目所有者已进一步明确：本轮独立 Web 只验收桌面尺寸。390 像素宽度下现有外壳的侧栏和聊天区域裁切问题记录为后续事项，手机布局另做；本轮不接入旧手机云端中继，也不实施窄屏外壳改造。后文手机尺寸场景仅保留为原计划背景，不计入本轮通过范围。

真实 Docker 验收进一步确认：精简 Linux 环境缺少 `ps` 时，现有进程树查询失败，仍运行的父子进程被错误报告为无残留。项目所有者已批准本轮修复：Linux 的生产清理链路异步读取 `/proc`，保留启动 tick 与进程组复核，无法核验时明确报告清理未完成；Windows、macOS 维持现有查询方式。规格见 [进程树回收](../packages/services/src/process/process-tree.spec.md)，先完成解析、所有权和失败报告的定向回归，再复验真实 Docker、SSH、WSL。

完整安装包验收另复现了当前项目的运行时来源缺陷：安装包放在源码仓库内时，Agent 默认解析会先执行工作区旧 CLI。该问题不是官方 changelog 的独立条目，不能归成上游提交修复。按 [Agent 运行时来源](../packages/services/src/runtime-tools/agent-runtime.spec.md) 先补回归，再让生产 Electron 严格使用包内入口，缺失时明确失败；开发和普通 Node 远端保留原解析规则。此前混入旧 CLI 的运行结果只保留为问题证据，最终需核对真实子进程路径和字节哈希后，重跑模型、自动化、工作流、冷恢复及网络验收。

## 所有者和接口设计

| 事实或状态                       | 唯一所有者                                    | 适配方式与约束                                                                              |
| -------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 已接纳输入、队列及当前回合       | CLI/runtime CommandInbox 与 Runtime           | 沿现有 command admission，不在 Renderer/Host 添加第二份 accepted 队列                       |
| 未发送正文、模型原意图及临时附件 | Composer 草稿 owner                           | 读取 Host ModelSelectionView；普通目录/快照更新不覆盖编辑。接纳后按冻结 command/intent 交接 |
| 模型执行及请求错误               | 原 provider adapter 与 Runtime                | 成功/失败/取消/用量沿原规范事件；创建失败保存输入，真实错误不能伪装成成功或再次无条件重试   |
| 附件持久事实                     | 原 session store 与 artifact store            | 同一用户消息组装函数用于热路径、队列、重试、fork 和冷恢复；TCode 图片数量限制持续生效       |
| MCP 连接与开页凭证               | App 连接 owner 与 McpUiInstances              | 初次等待 ready；签发前复查 session/identity/generation。已签发实例不因等待重新获得权限      |
| 终端输出                         | TerminalService 对应 PTY 实例                 | 无订阅时有界缓冲，订阅后有序回放。退出和 dispose 清理同一实例，不靠延时补输出               |
| 未读事实                         | Host/TaskIndexRepo 的 unreadAt 与已有权威信号 | Renderer/Windows 角标仅投影；清除使用 expectedUnreadAt，前后台补写/清除共享顺序             |
| 标签与关闭意图                   | 当前 tabStore/导航 owner                      | 显式关闭事件阻断过期恢复回写，持久化仍只有原写入路径                                        |
| 分享内容                         | 原 share service + Hub 持久化                 | UI 只发预检/发布意图。工作流、图片与 manifest 协议先改 spec，再改双方，不接官方认证         |
| 更新安装                         | Main 自动更新状态机                           | ready 目标一经安装接纳即锁定；退出准备、安装交接、失败恢复只有一条状态路径                  |
| 插件存储                         | 原插件存储锁与文件 owner                      | 普通详情读不取全局写锁；manifest 懒写与安装/刷新仍共用锁                                    |
| 工作流限流与终止                 | 原并发治理器、driver、统一 failure policy     | Stop 原因只结算，不制造长并发冷却；用户恢复与重试由原接口决定                               |

```mermaid
sequenceDiagram
  participant Composer as 输入框草稿
  participant Host as 当前目标 Host
  participant Inbox as CommandInbox
  participant Runtime as CLI Runtime
  participant Store as 会话与附件存储
  participant View as 桌面或 Web 投影
  Composer->>Host: 冻结正文、附件及 ModelSelection
  Host->>Inbox: 按身份路由并串行准入
  Inbox->>Runtime: 已接纳的 command 与 intent
  Runtime->>Runtime: 创建本轮模型
  alt 普通模型创建失败
    Runtime->>Store: 沿原主链保存已接纳输入和附件
    Runtime->>Store: 保存规范错误终态
    Note over Runtime: 不执行 Context/SessionStart，不清除后续队列
  else 模型可用
    Runtime->>Store: 正常回合生命周期和历史
  end
  Store-->>View: 规范事实与既有恢复投影
  Inbox-->>Composer: 权威接纳/拒绝/未知结果
  Note over Composer: 拒绝保留草稿；未知继续对账；已接纳仅清理匹配内容
```

桌面 `desktop-continuous` 与 Web `web-remote-replayable` 分开验收，owner 与事实相同，投递和恢复语义不同。所有隔离 key 保持 `workspaceIdentity?.trim() || workspacePath`，文件操作/cwd 继续使用 workspacePath，保留 remoteSessionId、owner/lease 和 stale run 防护。

## 开发步骤及文件范围

### 1 规格、用例与来源清单

- 全面验收使用仓库固定的 Node 24.14.0 / pnpm 10.33.2；本次 Node 24.21.0 的基线仅作参考，不代替固定工具链还原。
- 重新核对工作区是否发生新改动；保留所有任务外内容。更新 [upstream-sync.spec.md](./upstream-sync.spec.md) 的本轮已批准部分，不覆盖上一轮验收历史。
- 安全 HTTP 路由如无现有 spec，则新增一个明确标注行为与允许路径的模块规格；同样仅为缺少规格的选定行为创建文件。
- 更新现有 `composerModelSubmission.spec.md`、`composerApprovalAndPlan.spec.md`、`conversation-share.spec.md`、`terminal-network.spec.md`、`desktop-auto-update.spec.md`、`mcp-ui/CONTRACT.md`、`workflow-runtime.spec.md` 及 Hub `hub.spec.md` 中实际受影响部分。
- 先写待验证用例与合成夹具，全部位于 `.codex-runtime/zcode-3.16.2/qa/`。旧有测试不移动；移植上游测试时保留来源和原断言意图，改掉公网、用户数据、产物位置及不适用的账号前置条件。
- 选定新模块先登记 architecture-policy、公开入口和合同；不能照抄官方整套 policy 或历史 baseline。当前 session 上下文声明的 contract.ts 实际缺失，不能据此导入不存在的入口；涉及该边界时先补真实合同或沿现有公开服务。

### 2 安全路径和日志

- 仅改 `packages/server/src/http.ts` 中盘符限定和目录包含判定，保留该文件的 TCode 网络/路由定制。
- 将官方日志过滤逻辑放到适合当前模块的公开共享边界，接入当前 remoteConnectionProgressContext、Host/Main 转发与用户日志输出；源参数的结构化错误码继续保留。
- 合成验证 Header、Basic/Bearer、Cookie、URL 查询、PEM、Windows/POSIX/UNC 路径、短秘密与多行。只过滤展示/诊断出口，不向产品添加原始敏感副本或外联上报。

### 3 Runtime 输入、模型与历史

- 按 contracts → adapter → Runtime → projection 的依赖方向适配 F02/F03/F04/F16。
- `turn.ts` 的创建失败轮复用原输入保存/终态主链；手动 compact/rewind 保留明确特例。模型图片数量失败与创建失败分别验收，不能扩大被接纳输入。
- runner-diagnostics、runner-stream、runner-generate 统一明确空超窗与有效 reasoning/部分输出，使用当前模型错误体系和用量 owner；保留既有 reactive compact 重置。
- message-history、session-history-hydrator、runtime/helpers/conversation 统一消息组装，处理 local_ref、inline text、PDF、图片/视频、原始顺序及失败 metadata；同步 canonical edit/retry/fork 读取。
- 附加目录从原已解析配置进入 ContextBuilder 和 Environment，运行中重建及子执行遵守同一配置来源；不增加新的目录授权。

### 4 MCP App 和终端

- App 暴露等待既有 MCP 连接完成的窄接口；mcp-ui 初次 open await 后重验 owner/代际，接线到当前沙箱和 bridge。取消、关闭和维护暂停复用既有信号，不启动平行 MCP 实例。
- TerminalService 使用同一 PTY 的有界输出缓冲。严格约定最大保留字符数，单大块也裁到上限；回放与实时输出保持顺序，最后监听移除后再缓冲。
- Emitter 的真实钩子顺序已核实为先登记 listener 再调用首订阅钩子；不改 RPC Emitter 的全局语义来迁就终端。

### 5 Composer、恢复和未读

- 先将 F05/F07/F08/F09/F14/F15 的现有触发场景落实为断言；已有保护通过则保留，不为了文件一致重写。
- 模型目录 loading 只能影响就绪门禁和派生显示，不能把最新正文、显式选择或临时附件恢复成旧值。提交期间的新正文属于下一条输入，accepted/duplicate 只清理匹配 revision。
- 关闭意图用现有 tab owner 与单调事件关联，拒绝旧的 reconnect/restore 写回，不把临时断连视为用户关闭。
- 核定未读统计涵盖哪些 workspace/Host，再将前后台事件与计数投影贯通。保留 SQLite CAS，修复补写和清除的顺序；Windows overlay/托盘只消费同一结果。
- 数据库已有 Worker 与异步入口继续复用。为同步 constructor、同进程/跨进程锁竞争、失败回滚、旧 Host 迟到消息补测试；只有确认新缺陷或选定新迁移需要时才引入统一 runner。

### 6 更新、插件与工作流稳定性

- 自动更新按 idle/preparing/installing/recovering 建立原入口的状态机，ready 安装接纳后不被迟到 manifest/检查错误替换，退出准备失败或安装失败后恢复可用进程；保留 Hub feed 和资源释放硬前置条件。
- 插件 protocol describe 普通读取不占整段写锁；bootstrap 向 marketplace 传现有 withWriteLock，只有缺 manifest 的懒写分支加锁。安装、刷新、卸载和抑制状态不换 owner。
- 工作流治理器与 driver 复用同一失败策略：不可重试的配额/认证/终止错误不进入限流冷却。保留 TCode 个人并发设置与已启用工作流，不引入官方灰度/套餐开关。

### 7 已批准的独立界面能力

- 模型/思考菜单：复用当前 ModelSelectionView 与选模回调；保留 model id/provider/options，不以文字推断档位；空目录仍能打开模型管理。只同步通用菜单、加载/焦点/Portal/布局，去掉官方账号分支。
- 工作流参数弹窗：限定视口高度，头尾固定、中间滚动、错误区有界；首个非法参数可聚焦滚入视口。不能限制参数个数掩盖布局问题。
- 图片预览：复制、下载、添加到对话共用现有文件引用与平台接口；按真实 MIME 命名，取消无成功提示，超限/损坏/剪贴板不支持有明确反馈；远端引用不能在本地读取同名路径。
- 文件浏览标签：复用当前 side-pane 与任务记忆，标签 key 包含来源/身份，不覆盖 WorkspaceShellLayout 全文件；桌面与 Web 布局分开验证。全面板/浮动输入若未获准则不实施。
- MiMo：在当前受管配置来源中增加 API/Token Plan 模板差异，旧 API 用户配置不被自动切换；用户保存密钥前不发模型请求，不增加后台连通性探测。

### 8 分享与 Hub 契约

- 先改 Hub 和客户端 share spec，声明新增工作流快照字段、能力协商、图片/文件类型与大小预算以及旧客户端/旧 manifest 的读取规则。
- 客户端复用现有预检与发布，增加弹层及工作流内容投影；Hub 仍是唯一服务端，旧分享链接、免登录契约和当前文件存储继续有效。
- 工作流内容视为可共享的静态快照，不在查看页执行脚本，不带凭据、宿主绝对路径或任意远程读取能力。外部图源不能自动绕过现有资源约束。
- 双方结构校验、上传/取消/部分失败、旧新互读、过大/损坏 artifact、图片原字节和只读页面布局一起验证。

## 已批准的项目改造

按以下依赖顺序实现，覆盖完整的数据和交互链路：

1. 在新的 project/project-storage 合同中定义逻辑项目、主目录、附加目录、任务组织归属和读写命令；Host 持有组织事实，CLI 持有执行事实。
2. 使用增量 SQLite 迁移，保留历史 SQL 与 checksum。旧项目种子只取当前 Host 已保留的 workspace/settings，不从所有历史任务目录或最近访问记录制造项目；无匹配归属允许为空。
3. 项目改名不改 cwd；移动任务只改归属，旧会话执行目录固定。相同目录的不同项目分别持有新建草稿和 Recent；远端项目按上游单 root 合同处理，不接受本地伪造 hostId 绕过校验。
4. Composer 新建作用域贯通存储、预热、目录引用、附件、导航和 pending command 交接；不只改变 localStorage key。首次输入真实 accepted 后才消费新建目录引用。
5. 侧栏编辑、改名、多目录选择、拖动排序、失效主目录提示与新建门禁，均读同一 Host 项目树。历史可读不要求复活用户目录。
6. 归档按 Host+projectId 分组、默认折叠，保留已删除项目与未归类任务的身份；批量失败只反馈实际结果，不按 cwd 重新归位。
7. 从当前 TCode 旧库及合成大历史库执行首次升级、重复打开、失败回滚、备份恢复和旧新兼容验证；不读取或升级真实用户数据库。

```mermaid
flowchart LR
  Settings[旧保留项目设置] --> Migration[Host 增量迁移]
  Migration --> Projects[项目组织存储]
  Cli[CLI 会话与执行目录] --> Facts[现有任务事实同步]
  Facts --> Projects
  Projects --> Tree[只读项目树]
  Tree --> Sidebar[侧栏与归档]
  Tree --> Composer[项目草稿和目录准备]
  Composer --> Admission[原 CommandInbox]
```

## 若批准远端常驻服务

1. 明确 Source Server、连接配置、兼容清单、稳定身份与 workspace alias 的严格协议，更新现有远程 spec。设备身份与实际目录各自独立，继续使用现有构造/解析工具。
2. 远端发布物与摘要清单由 Hub/离线输入提供；设计现有静态分发或必要 Hub 契约，不保留官方互联网下载地址、fallback fetch 或账号依赖。
3. SSH 用隧道字节通道，WSL/Docker 用对应传输适配器连接远端 loopback；服务 daemon 成为远端会话的唯一运行 owner。Local Host 仍按窗口存在，不另起 Desktop Remote Host。
4. 迁移旧连接身份及任务记录，控制端以稳定 server id 构造 identity，远端保留既有 canonical key/别名兼容。不能按同名 path 合并两台设备。
5. 首连/重连的模型与设置下发继续遵守 TCode 当前配置来源、用户代理和内网政策；凭据保留本机受控存储，不写进日志和分享。
6. 设备设置页只展示同一 Host 管理快照；状态、取消、重试、版本升级、迁移失败报告复用服务命令，不让 UI 伪造在线/ready。
7. 本地断连/关窗/退出后远端任务继续；重连同一 session，不产生第二次发送。网络恢复、版本不兼容、旧端升级、owner 变化与 stale run 均需实机证据。
8. SSH、WSL、Docker 分别验证安装、启动、断连、重连、更新和清理；Linux amd64 与 arm64 分开报告，未有 arm64 实机不能写已验收。Server/Agent 崩溃后自动续跑不属于官方本轮保证。
9. 手机仍复用已有 attachment/replayable 链路，不同时恢复外部手机 relay、OAuth、设备云服务或 Server URL 直连入口。

```mermaid
sequenceDiagram
  participant UI as 桌面 Renderer
  participant Host as 窗口 Local Host
  participant Transport as SSH/WSL/Docker 通道
  participant Server as 远端常驻服务
  participant Runtime as 原会话 Runtime
  UI->>Host: 连接既有目标
  Host->>Transport: 发现/安装/握手
  Transport->>Server: 回环入口字节传输
  Server->>Runtime: 同一 workspace/session attachment
  UI->>Host: 断开或桌面退出
  Host--xTransport: 释放控制通道
  Note over Server,Runtime: 任务仍由远端 owner 执行与持久化
  Host->>Transport: 重连并验证稳定身份/版本
  Transport->>Server: 重新 attachment
  Server-->>UI: 原会话事实与恢复状态
```

## 若批准工具搜索

完整移植 contracts → tool registry/search/deferred-call → adapter Native/Local/Off → Runtime/stream admission → SQLite metadata/hydration/compact → CLI 参数与子 Agent 继承。

Native 只在 provider 声明支持时发送相关协议；Local 从当前允许目录投影 schema，DeferredToolCall 复用同 callId 与现有校验、审批、hooks、取消、后台任务和媒体结果，不另建执行器。冷恢复必须保留内部目标工具与包装标记，切模型/撤销权限后不得执行过期发现引用。

默认 off。官方 CLI 的 `--toolsearch-mode` 可复用；官方桌面上下文目前仍是 off。若要求桌面可启用，先确定设置作用域、可见开关和默认值，再实现严格设置 schema 与传递链，不能将未接线代码宣称为已可用桌面功能。

## 集中测试计划

所有新脚本、测试、夹具、数据库、用户目录、日志、截图、视频、覆盖率及报告放 `.codex-runtime/zcode-3.16.2/`；TEMP/TMP 指向该目录的 tmp。QA 工具缺失时仅在其 qa 子目录固定版本，不把 QA 工程写进产品 pnpm-lock。官方源码副本不执行不明下载/初始化脚本。

### 静态和固定资源门禁

- 根 `pnpm typecheck`、`pnpm lint`，并执行完整桌面 `pnpm exec tsc -b packages/desktop --pretty false`；CLI 另执行其实际 typecheck/lint 入口。比较前后警告，不能以根检查只覆盖 Host 代替全部桌面子工程。
- `pnpm architecture:check --changed`、本轮文档/代码格式检查、`pnpm verify:source-assets`；涉及依赖时审查锁文件与第三方许可证，涉及导出删除时用 dep:refs。
- 类型检查先于生产构建，不与构建/运行验收并行。检查输出不可当作正式可运行目录。

### 单元、集成及契约场景

| 场景               | 准备和操作                                                                            | 必须断言与证据                                                                              |
| ------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| HTTP 文件包含      | 隔离静态根、普通/编码/跨盘/UNC/同盘根外路径、SPA/API/WS                               | 根外不读，404 不被 SPA 覆盖；合法资源、鉴权与普通 Web 正常；Windows 真实 HTTP 响应          |
| 日志过滤           | 合成短密码、PEM、Header/Cookie、多行和路径、普通诊断                                  | 秘密不出现且短秘密不破坏正常单词；码表与 requestId 保留；过滤输出快照                       |
| 模型创建失败       | 首发/续发/排队，注入创建失败、保存失败与取消                                          | 已接纳输入及附件保留、错误首因正确、终态一次、SessionStart 未误消费、下一次可继续           |
| 超窗和部分输出     | stream/generate、raw reason、zero usage、reasoning 签名、部分文本/工具                | 明确超窗走原 compact/错误恢复，不无限重试；部分内容与用量不丢；连续两次真实 overflow 可恢复 |
| 附件恢复           | 混合文本/PDF/图片/视频/path，冷重启、fork、编辑、重试、compact                        | 供模型内容与顺序一致，真实失败不伪装成功，local_ref 可恢复，图片上限仍生效                  |
| 附加目录           | 空、多个、重复、含中文/空格，子执行和重建                                             | 只投影已解析目录；不扩大工具权限；旧单目录流程正常                                          |
| MCP App            | 延迟 ready、失败、取消、关闭、连接换代、重复 open                                     | 首次不抢跑，旧凭证失效，late result 不签发新实例，资源/调用审批仍有效                       |
| 终端               | 首批输出早于订阅、重订阅、回放中实时输出、单超大块、多块超限、退出/dispose            | 顺序正确、无重复、严格上限、终态清理；本地/当前远程的真实 PTY                               |
| 编辑/模型切换      | 快速输入、切模型/思考、目录 loading、旧 snapshot                                      | 正文和最新显式选择不回退；一次提交冻结完整配置，迟到回包只影响匹配范围                      |
| 草稿导航/首发      | 切 workspace、同路径不同 identity、新建/历史/导入、首发等待继续输入、失败/unknown ACK | 草稿隔离，未接纳保留、已接纳不复活、临时附件不串会话；当前模型/权限 Recent 按原合同         |
| 未读               | 前台完成后离开、后台完成、聚焦、旧点击 CAS、多窗口、手机已读                          | 同一权威未读，补写/清除按序，旧 marker 不清新未读，角标无重复                               |
| 关闭与恢复         | 关闭 tab 同时连接回包、退出重启、恢复未完成、断连后关闭                               | 显式关闭不复活、资源释放一次、未关闭项可恢复                                                |
| 工作流弹窗         | 无参数/大量参数、长说明/长错误、校验失败、运行中重复点击                              | 头尾和按钮在视口内，只有中段滚动，首个非法项可见，运行仅被接纳一次                          |
| SQLite             | 旧库、新库、同进程两连接、另一进程持锁、失败/取消/崩溃恢复                            | 事件循环可响应、锁预算正确、checksum 不变、未提交回滚、业务不读半迁移连接                   |
| 缺失目录           | 主目录移走/普通文件/不可访问/恢复，附加目录缺失，远端同名路径                         | 旧 fallback 不回归；历史可读，操作错误可解释；不创建/切换错误目录，不本机探测远端           |
| 更新退出           | 下载 ready、迟到检查/错误、退出准备失败、原生安装同步/异步失败、重复安装              | 安装目标锁定，交接一次，失败恢复可用进程，Agent/Host 释放；Hub feed 不变                    |
| 插件详情锁         | 安装慢下载同时开已缓存详情，manifest 缺失同时刷新/安装                                | 缓存读不被长下载阻塞，懒写仍串行，无半文件；禁用/抑制/重启/卸载/Hub/个人来源全流程          |
| 工作流失败策略     | 合成 quota/auth Stop、普通并发限流、重试、取消、恢复                                  | Stop 不冻结并发桶，真正限流仍退避，无票据/资源泄露，当前并发设置有效                        |
| 图片动作           | PNG/JPEG/WebP/SVG/未知 MIME、超限/损坏、取消、剪贴板拒绝、远端引用                    | 扩展名与字节相符，真实保存成功才提示成功，引用归当前对话/身份，无跨 Host 文件读取           |
| 模型菜单           | 空目录、长模型名、仅 off/单/多档、键盘/触屏、webview 外点                             | 无效值不制造选择，菜单与滑杆焦点稳定，外点只关菜单，管理入口可达                            |
| 分享与 Hub         | 旧/新客户端和 manifest、工作流/图片、取消/部分失败、Hub 失联                          | 结构和预算严格、静态工作流不执行、无认证回流、旧链接可读、图片真实呈现                      |
| 文件树页签         | 多文件、重名/跨身份、关闭/重开、变更/删除、任务切换                                   | 标签和文件来源一致、不恢复已关闭项、不串内容、现有 diff/终端/插件面板正常                   |
| MiMo 模板          | API 与 Token Plan、旧配置、无 Key、Hub 刷新与缓存                                     | 端点/能力正确、不自动迁移旧选择、不主动请求公网；联调使用回环桩或用户已配置内网服务         |
| 可选项目/远程/搜索 | 仅在相应范围批准后追加该分支完整场景                                                  | 各分支的旧新数据、身份、错误、取消、重启和运行证据单列，不能只做 UI mock                    |

当前已枚举 107 个既有测试文件；实施前重新按 Git 与各包 scripts 枚举全部实际入口，补查其他测试命名，排除移除产品能力的上游测试而不删除当前测试。现有 Node/tsx 测试按包别名和文档分批执行，Hub 全部测试另执行并去重统计。迁入的上游 Vitest/桌面测试使用独立 QA 配置与真实产品入口；不以删断言、放宽等待或大量 skip 达成通过。

### 全功能界面验收

从隔离的新用户数据和当前旧数据副本分别运行：工作区打开/切换/关闭/重启；新建与历史任务；发送/停止/队列/编辑/重试/fork/compact；模型和权限/Plan；工具卡片和附件；文件树、预览、Diff、终端和侧面板；插件/MCP/MCP App/Gen UI/Visualize；工作流、已保存工作流和自动化；分享/导入；设置/主题/语言/快捷键；Hub 模型、插件、技能和使用统计；当前 Web 与现有远程连接；更新检查/下载/安装恢复。保留官方账号等防接线守卫。

每个当前存在的功能至少有成功、可恢复错误及与其相关的取消/恢复断言；无效组合必须写明产品不变量，不能以经过某页面算作该功能覆盖。具体用例清单在开发前固定，真实模型成功路径需要现有可用的用户配置或内网测试模型；无可用模型时列为缺少条件，不能用桩冒充端到端推理。

布局覆盖所有被修改的界面：桌面实际允许的最小窗口、1440×900、1920×1080；Web 360/390 宽度和 768 平板；亮/暗、中文/英文、长模型名/长路径/大量参数、空态/加载/错误态。检查元素矩形、重叠、裁剪、横向溢出、焦点、滚动区和底部主按钮，再人工查看截图与真实页面。DPR 仿真与实际 Windows 缩放分开报告；窄桌面不冒充手机真机。

UI 验收按 agent-browser/适用 Electron 技能进行真实交互；控制台、Renderer 异常和 Main/Host/CLI 日志共同检查。自动化结果与人工观察分别留证，不承诺无设备条件下的全平台或硬件覆盖。

### 生产产物及外联

完成类型/静态门禁后再以 `TCODE_ENV=production` 构建本机平台候选包。`TCODE_DESKTOP_DIST_DIR` 与 Hub `--out` 指到本轮 `.codex-runtime` 目录，使用固定 latest 路径保留本轮最新产物；不覆盖既有正式安装和用户数据。

检查 afterPack 的 app.asar/额外资源、Agent 独立运行、固定库及许可证、Hub 更新源、动态依赖及独立 Computer Use/文档环境。安装升级测试使用隔离安装目录与数据副本，恢复既有快捷键、设置、插件、历史和队列。

按 egress-verification 执行解析阻断、捕获代理、连接采样和 NetLog；覆盖首次启动、空闲、设置、插件/技能、MCP/Gen UI、模型、分享、更新及获准远程场景。内网 Hub 最小模型用量上报继续工作，外部遥测固定 false；用户配置/开启的模型、代理、MCP 和联网工具按原允许规则验证。

Windows 产物不代替 macOS/Linux；没有真实远端/ARM64/手机硬件或网卡级抓包时，报告明确覆盖边界，不能把“未发现”写成“不存在”。

## 交付与审核

### 已确认的补充规则

- 项目新增、移除附加目录只影响之后新建的任务。每个任务固定创建时的主目录和附加目录，运行、重启、冷恢复及派生执行采用同一快照。升级前单目录任务的附加目录快照为空，不从后来编辑的项目反推。
- 附加目录的命令、技能和子代理前缀规范空白为连字符；同名或规范后重名时，使用由目录路径产生的稳定短后缀。界面目录名保持原样，不修改磁盘名称。
- Windows 系统角标涵盖本机全部项目和各窗口已连接远端的已知任务。各窗口提交任务身份投影，宿主跨窗口按完整任务身份去重，不能直接相加或取最大值。侧栏继续显示当前窗口能访问的来源。

- 分享导入按“分享＋工作区身份＋项目”分别去重。同一项目重复导入复用，不同项目共用目录时分别保留任务；远端导入继续使用原有本机会话目录回退，不沿用远端项目 ID。
- 项目所有者进一步确认：远端也纳入新项目容器。旧远端任务缺少完整工作区身份时，保留历史索引主键，在现有远端服务边界实施双向身份转换，并验证恢复、归档、未读、文件和订阅。重复记录明确检测，不能静默合并或按路径回落到本机；本轮不引入常驻服务和设备管理。

- 形成来源与本地改动对照、实际文件清单、规格变更、测试清单和结果、UI 截图、已验证边界、未验证项及风险。
- 更新开发/部署/外联和实际受影响的用户文档，纠正旧上游同步说明，不将 `.codex-runtime` 变成产品依赖。
- 保留本轮最新候选产物与必要证据。既有运行目录不自动删除；需要清理时先列出绝对路径和归属范围，再取得明确同意。
- 当前没有需要提交的遗留改动。后续是否按功能提交、正式版本号与发布动作由项目所有者明确授权；提交署名遵守 Huang <h@xnozo.com>。
- 向项目所有者提交实际结果和逐条审核答复，未明确通过前不把完整任务标为验收完成。

2026-10-21 补充授权：项目所有者要求全面审核本轮所有未提交改动，发现问题直接修复并测试，确认后提交代码。按此授权完成审核后按功能提交，不再等待技术决策；推送与发布不在本轮授权范围内。追加审核、修复与当前验证边界见 [审核记录](./upstream-sync-3.16.2.review.md)。
