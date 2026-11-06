# ZCode 3.15.1 同步规格

来源固定为 ZCode aac4755666d09fdcd70272fcf063c077a639015f。项目所有者于 2026-10-12 批准新版计划。按能力移植，复用上游契约、实现和资源，保留 TCode 内网、Hub 与当前本地开发边界。

## 范围

全部同步：浏览器权限、HTTP/代理、工具结算、多媒体持久化、队列编辑重试、模型发送顺序、文件差异、分享图片、已有远程可靠性、布局、离线打包；ApplyPatch、工作流增强、MCP 交互页面、Gen UI/Visualize；子 Agent 配置快照、响应风格、本地配置导入、语义召回、Memory Dream、聚合文档内容和回归工具。

不引入 Superpowers/模拟器、手机中继/Android、Server 直连。官方账号、套餐、闲时任务、官方 MCP 和遥测保持现有惰性规则；遥测固定关闭。

当前单 Agent 边界保持不变：任务元数据只接受 glm，历史第三方启用设置在设置校验时移除。工具身份和答案不恢复 Claude ACP 文本或 Codex nickname 推断；工具失败以当前规范状态为准。新增 Visualize 的产品清单作者沿用 TCode，实际来源和许可仍署名 ZCode。帮助和命令面板不恢复已移除的外部产品文档入口。

响应风格与插件页面网络字段必须贯通设置的 patch 校验、完整读取校验和持久化重读；缺省网络关闭、允许列表为空。未知的外部 relay 字段不进入本轮设置，也不恢复手机中继行为。

## 所有者与接口

- 浏览器权限由 Main 权限管理器拥有；UI 通过平台接口确认，运行期和持久授权分开。
- 配置由目标 Host 服务拥有。Renderer 只拥有草稿；模型和响应风格随输入准入冻结，CommandInbox 拥有已接受队列。
- 工具终态、会话 artifact 和变更记录由原 Runtime/存储拥有；工作流运行事实由 engine/journal 拥有。
- MCP 页面能力由 Agent 当前实例拥有；Host bridge 验证转发，Main 负责沙箱，窗口页面管理器负责实例生命周期。
- Gen UI 文件由执行 Host 校验输出根，交互状态由本机 Host 按身份和会话保存。
- 记忆内容沿原服务和存储；召回缓存与 Dream 锁不替代持久记忆事实。

```mermaid
flowchart LR
  Draft[用户草稿和选择] --> Host[目标 Host 解析]
  Host --> Submit[冻结输入执行配置]
  Submit --> Inbox[CommandInbox 串行准入]
  Inbox --> Runtime[既有 Runtime]
  Runtime --> Facts[持久事实和规范事件]
  Facts --> Desktop[桌面连续投影]
  Facts --> Web[Web 快照与缺口恢复]
```

身份统一使用 workspaceIdentity 的非空值，否则使用 workspacePath。文件操作和 cwd 使用 workspacePath。保留 remoteSessionId、owner/lease 和 stale run，Desktop continuous 与 Web replayable 分别验收。

## 默认行为与兼容

浏览器“本次运行期间允许”在应用退出后失效。响应风格默认不注入提示；空内容预设不伪装成有效功能。语义召回保持 default-index，Dream 不自动触发。插件页面额外网络默认关闭，启用需要显式开关和允许域，并同时满足 CSP；资源缺失不能走 CDN。配置导入不自动启用新联网来源，不改写源文件。

工作流引擎作为随包本地能力提供，默认按需激活；不依赖已裁剪的官方账号或套餐服务，也不新增 Hub 对个人运行参数的控制。Host 返回同一份能力与当前个人选择的快照，Renderer 只缓存该投影；选择写入现有个人设置后，Host 串行同步已活动的 Agent，再由界面重读。远程 SSH、WSL、Docker Host 复用桌面推送的选择；未活动 Agent 不为同步启动。

已完成工作流的“已保存”入口经现有自动化导航落到工作流详情，项目级入口携带 workspace identity。“再次运行”仅在启动被接受后经现有会话导航切到新会话。壳提供上游 SavedWorkflowHubProvider，卡片不自行改变工作区或模拟已接受状态。

响应风格的读取快照与创建、编辑、选择、删除共用文件所有者的串行入口；先提交读取、后提交编辑时，已接受输入保留读取时的正文。`outputStyleSnapshot=null` 明确表示本次默认风格，字段缺席仅服务旧历史兼容。该字段及插件页面消息来源贯通准入、队列、转录、冷热投影、编辑和重试目标，UI 不根据当前设置重建已接受输入。

Memory Extraction 继承成功回合的实际模型句柄，不按会话当前选择重新解析。入口已由本次选择创建的模型，其默认推理级别不能因输入未指定该字段而被误判为不同选择；显式指定且不匹配的推理级别仍需重新创建。

工具权限模式的协议类型与上游运行时保持一致，接受 default、guarded、acceptEdits、dontAsk、bypassPermissions 及现有 build、auto、autoEdit 历史别名。严格 schema、持久投影与客户端声明使用同一取值集合；别名兼容不自动提升权限，权限决定仍由当前 Agent 策略作出。

文档继续使用一个 document-skills 插件、router 和四类技能，升级四份 0.1.8 内容；旧身份、启停、suppression 和历史引用兼容。保留离线渲染器、环境检查和用户模型，不自动安装或下载依赖。

## 实现与验收

修改各行为前先补其模块规格。共享协议同步严格类型和运行时 schema，跨包走公开入口，UI 经 hooks 访问服务。现有本地改动三方比较，不能直接覆盖。

本轮新测试、夹具、验证工具和全部证据位于 .agent-runtime/upstream-sync；现有测试保留并全量执行。每项覆盖成功、失败、取消、恢复、权限及身份交叉。必须执行 typecheck、lint 和架构检查，并完成真实 UI/布局、production 包、升级、四类文档和打包产物外联验证。模拟与实机结果分开，缺设备或平台如实记录。完成后更新现有用户、开发、部署、离线技能和外联文档，交付审核。

<!-- aac475-final-notes -->

验收需区分已执行、环境受限和未执行项。生产包的四层覆盖率为当前交互范围，不承诺百分之百源码覆盖；虚拟媒体设备验证 Electron 权限流程，物理摄像头、麦克风、USB/HID/串口、各目标 OS 与真实远端服务另列边界。清理成功后同进程重新打开插件页与 Gen UI，使用全新页和空浏览器存储。

## ZCode 3.16.2 已批准同步

2026-10-20 项目所有者批准来源 3c5b227649371507ddc4eb46ac5133afe6db1cab，基线 cb6d886d7202a8211df28d73412e076c177b3735。实施范围和验收场景以 upstream-sync-3.16.2.plan.md 为准，包含适用缺陷、通用模型思考菜单、Windows 未读提醒、分享增强、图片操作、文件浏览标签、MiMo 手动 Key 模板，以及多目录项目、项目改名和按项目归档。远端常驻服务、设备管理、工具搜索不属于本轮范围。

历史只读与执行目录兼容、workspaceIdentity 隔离、既有 SSH/WSL/Docker 路由和 Host owner/lease 持续有效；不恢复官方账号、闲时任务、遥测与公网依赖。所有新增测试、数据、日志和产物位于 .agent-runtime/zcode-3.16.2，已有测试不移动。开发完成后集中执行全面验证；失败定向修复后继续剩余回归，所有受限部分如实记录。
