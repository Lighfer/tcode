# plugin-ui

Renderer 模块，层序 `domain → app → adapters → components`；公开入口为 `index.ts`。

宿主声明`experimental["zcode/nestedFrames"]`时，Main已按frame层级区分插件自身重载与文档内部预览导航；内部srcdoc/about:blank不撤销实例或MessagePort，插件自身重载仍失效。旧宿主不声明此能力，插件据此降级。嵌套页面继续受原CSP、网络和浏览器权限约束。

- 窗口唯一页面管理器统一管理 MCP 与 Gen UI 的容量和回收；`createPage` 持有 MCP controller、AppBridge、独立 workspace/session lease、通知 feed 和内存快照。卡片、侧栏只登记锚点。内联页面位于滚动容器内部，侧栏单独定位；原子移动保留同一 guest，不重读资源、不重新握手。解绑必须在 DOM 卸载前同步移入隐藏承载区。
- 页面承载容器只负责布局，不接收鼠标命中；webview 显式接收点击。webview 释放后的空容器不能遮挡宿主重载按钮，内联、侧栏与预览共用此规则。
- 逻辑键包含 workspace identity（本地 fallback 为路径）、session、plugin、server、resource 和逻辑视图。surface 显式共享；普通工具只按明确的 widgetSessionId 与相同权限范围共享，否则按 toolCallId 隔离。禁止同回合同资源推断合并。
- UI 不接触插件 HTML、数据库和连接凭据。经 `IPluginUiBridgeService` 获取句柄，平台端口只校验 sandboxId/initId；请求与 live 通知绑定 Agent runtimeId/generation/token/appIdentity。
- 官方 ext-apps 2.0.0 每活页面一个 AppBridge；握手期限 15 秒。保留 `experimental["zcode/…"]` 的 widgetState、resourceSubscribe、surface、CSP 扩展；不模拟完整 OpenAI API。
- App-provided tools 在 initialized 后发现与登记；认领后用官方 SDK AbortSignal 执行，模型取消沿 live-only delta 到页面。callId 去重，终态结果不可再写入。页面调用 MCP 的目标由宿主固定，复用 Agent 的权限和审批路径（只读声明与 app-only 桥接调用的预授权规则见 `apps/tcode-cli/packages/core/src/mcp/app-panel-preapproval.spec.md`），原始结果直接返回。
- 页面 `availableDisplayModes` 是硬约束；inline/fullscreen 对应内联/侧栏，pip 保持当前模式。高度默认 240px、范围 [80,1200]，hostContext 只回传 width/maxHeight，避免高度回环。布局按帧合并。
- 工具行只从页面owner的握手能力快照派生inlineAllowed，不另存一份允许状态。能力未就绪不认领inline surface或自动打开侧栏；fullscreen-only页面不挂空白内联卡片和固定按钮，改为沿原入口手动打开侧栏。inline-only页面保持内联，即使资源偏好fullscreen也不自动越过能力限制。页面owner在没有锚点时也启动原controller和隐藏承载区，完成握手后才投影实际能力；握手前失败仍显示原卡片的错误与重新加载入口，不等待能力或侧栏就绪。
- widgetState 仅接受页面主动提交，唯一内存 store 按逻辑键隔离；重建时在 `hostContext["zcode/widgetState"]` 下发。切位置不复制；手动重试、任务淘汰、来源撤销清除；应用重启为空。
- 页面真实可见性只由PagePlane锚点裁决，经`hostContext["tcode/visibility"]={visible:boolean}`只读投影，初始和握手读取最新事实。后台保留的guest可能仍报告document.visible，不能据此当作用户正在查看；隐藏通知让App自行停止可见性轮询，不改变原后台保留与已接纳业务执行合同。
- controller释放时先捕获原scope/instance及正在执行的callId，逐项请求取消，再关闭原instance并等待资源释放；不能先等待closeInstance而把权限等待者留在释放依赖内。旧scope的取消不读取新handle，不清其它面板的请求。取消与权限终态仍由Agent权威处理，不按tab关闭静默删除交互。
- 普通活页面连续离屏 5 分钟后可回收；资源真实声明 `ui.backgroundRetention: true` 的 MCP 页面至少保留 4 个后台实例，超过后只回收闲置满 30 分钟且不忙的候选。可见页面、审批和实际调用不回收；普通页面轮询不延长保留时间。Agent 原子确认空闲后才释放。最多 30 个任务和 64 个活页面，容量 admission 串行；无法安全回收时返回错误。任务删除同时取消排队创建。原生后台执行只投影到该沙箱代际，不关闭所有页面的后台节流。
- 已获准的主动释放先按原 sandboxId 解除导航/崩溃监听，避免 Main 停止页面的 about:blank 导航误报崩溃；真实运行中的导航/崩溃仍进入 error，重试后重建。
- 释放顺序：失效凭证、取消调用和登记、有界 resource-teardown、关闭端口/guest、释放 feed/lease。迟到 prepare、注销和锚点清理只作用于捕获的原实例。卡片卸载不切断保活页面的订阅。
- `sendFollowUpMessage` 仍走既有会话动作和手势/可编辑确认；确认完成后验证实例。只读会话不登记动作。`updateModelContext` 只投递到该 workspace/session 的 composer，不是数据库状态。
- `display.ui` 无效、Web/手机/远程、不支持平台或初始化失败继续普通 MCP 卡回退。工具行替代与折叠策略仍由投影派生；不会另建 accepted-input queue 或改变 continuous/replayable 语义。
- 工具失败、取消或 `display.ui.isError` 只保留普通工具记录，不占用 inline/侧栏区域、不自动开侧栏，手动固定/showInline/最近回合不能越过此门禁；失败不替代已有成功页面。原始错误结果及页面通知语义保持不变。
- 侧栏“+”菜单里的插件入口选中后菜单随即卸载，承载它的 hook 实例也随之失效。打开动作必须在选中的同一事件内使用菜单展开时已读取的面板清单直接打开；找不到面板时给出“界面不可用”提示，不得依赖卸载后才返回的异步重读，也不得因目标失效而静默返回。空白页入口常驻挂载，保留打开前重读最新清单的做法。

组件只经 hooks/服务端口访问外部能力；controller 不导入适配器，domain 只做纯计算。侧栏 tab、composer 上下文仍由既有 UI owner 持有，不与页面状态重复写入。

`preferredDisplayMode: fullscreen` 每次实际工具调用只消费一次；记录归既有侧栏内存，按 workspace/session/plugin/server/resource/toolCall 隔离，随其窗口缓存保留与淘汰。工具行重挂不能重新触发打开并覆盖收起偏好；已显示在侧栏时也消费该调用。手动打开、页面请求以及新工具调用仍走原入口。

- Sampling 使用官方 oncreatesamplingmessage；只有可操作任务声明 sampling:{}。请求携带完整实例凭证，SDK signal 经显式 cancel 到 Agent；controller 将采样计入 busy，切展示位置不取消/重发。结果不进入主聊天；内容扩展和进度仍 pending。

`hostPrimitives.ts` 对 Gen UI 公开 MessagePort 传输、原子移动页面承载层、窗口级容量管理、主题投影和会话动作读取。Gen UI 不复用 MCP 工具调用控制器。绑定显式区分自然流、容器定位与侧栏；Gen UI 预览使用原容器 popover，不重新挂载页面。

## 时间线展示接线

ConversationTimeline 使用上游 `deriveLogicalUiInstances` 对当前会话工具行推导资源实例，发布给唯一的实例展示 store，并将同一个 pin resolver 传入回合及工作段折叠逻辑。相同 surface 的多次成功仅最新一次拥有页面锚点，失败及取消不替代成功页面；普通工具记录仍全部保留。最近三个回合默认展开，用户固定或收起经既有 disclosure store 广播，不能由每张卡片各自推测。真实时间线验收覆盖成功和失败混排、固定、历史折叠以及侧栏往返。

草稿面板的有效session由SessionPane只读登记，Runtime冷激活就绪前不开放；focused pane只改变插件面板可见性，普通侧栏仍使用原owner。页面retain直接委托预热协调器，首发同session提升；真正换代撤销页面与当前Composer上下文。Composer仍是待发送上下文的唯一owner，不引入官方全局pending上下文store。具体事件顺序和失败边界见`../v4/composer/draftPluginUiSession.spec.md`。
