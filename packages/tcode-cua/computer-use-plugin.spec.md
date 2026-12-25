# Windows x64 Computer Use 分发与升级

## 0.6.8 的观察结果

在 0.6.7 的 Windows 适配上同步 ZCode 4.2.0 的 SDK 结果投影。使用原有原生组件，最低客户端为 TCode 0.0.23，依赖随该版交付的共享宿主 0.7.2。0.6.5 至 0.6.7 的分发字节不变。插件仍需用户从内网 Hub 安装并显式启用。

```text
SDK 收到一次工具结果
 ├─ 绑定、内部元素读取或 emit:false → 只保留宿主结构化信息，调用方仍收到返回值
 ├─ 正常观察 → 截图与帧引用相邻，附同次精简元数据，移除完整元素表与重复树文本
 └─ 工具出错 → 保留错误和恢复指引
             ↓
共享宿主合并单次执行的结果 → 保留最后可见帧及配对信息 → 返回给模型
```

平台方法解封时忽略独立的元数据副本，不改变单文本或单 JSON 载荷的返回类型。测试用固定输入生成实际 SDK，核验可见与静默观察、元素读取、媒体与元数据归属、错误和旧接口。候选 ZIP 通过真实安装与升级验证后固定，后续构建不得覆盖。

## 来源与包契约

0.6.6 至 0.6.8 的原始组件为 ZCode 3.17.2 中的 Computer Use 0.6.5，目标 Electron 44.7.0。安装器来自官方 Windows x64 下载地址，Authenticode 状态 Valid、签署者北京智谱华章科技股份有限公司；原安装器长度 233839504、SHA-256 `41edab524e9636451ba9db3f4d78b68d166e5602401267a14e63317f89c43e48`。固定输入包含来源清单、SDK、原共享运行时、helper、Windows x64 原生模块及实际依赖，不执行原应用入口。

`ax_native.node` 原字节随包保留（839576 字节，SHA-256 `11f8bc9c053636fd7199a1e5802a82df652db6bf5ae232165bc530da7530b534`）。来源组件版本、TCode 分发版本、桌面 Electron 版本分别记录，不能混用。既有已发布 0.6.5 ZIP 及其哈希保持原样，继续作为真实旧包升级基线。新构建拒绝复用已发布版本号，也拒绝覆盖既有输出 ZIP。

## 本地适配与生命周期

保留三个既有 Windows 适配的行为契约：元素操作必须仍在已观察的同一窗口当前树内；UTF-16 文本选区通过系统 .NET Framework/UI Automation 桥接；粘贴在目标读取确认后恢复原剪贴板。新 helper 已具备原生 Windows 读取确认能力时保留原路径，仅缺少该能力时使用原有本地文本粘贴适配。原生剪贴板格式、读取方校验、窗口代际与截图权威校验不得因重打补丁被降级。

新版原生元素引用包含数字代际后缀。helper 必须先使用完整引用核对原窗口当前树，再由文本选择桥接解析原生 runtime ID；不得以去掉代际后的引用代替存活校验。桥接验证失败或无法确认选区时，调用必须返回可识别错误，保留可能已经派发的状态，不得报告选择成功或自动重试。

SDK 保留官方新增拖动策略、目标树与多会话光标能力。REPL 主线程传入调用标题和可信会话上下文，Worker 无权伪造目标应用或截图事实。截图只认本地既有精确 raster/最新帧权威门禁；不加会话功能使用标签。多光标、实际输入、文本选择与剪贴板的真实操作由 Windows 验收执行，静态导出和模块加载不能证明操作成功。

升级/禁用/卸载沿现有 MCP 连接池维护边界：停止新 admission，释放共享 REPL，停止 helper，原子替换目录；失败保留原包并恢复 admission，成功恢复后原会话下一次调用使用新包，不重建 Agent 隐藏恢复问题。

## 宿主与截图契约来源

宿主及截图函数从签名已验证的 ZCode 3.17.2 分发文件按 AST 恢复，来源和恢复字节分别记录在 vendor/provenance.json。无 CUA 候选且 helper 未运行时，resolver 不得后台预热；明确授权的 Windows 共享 node_repl 候选仍沿同一 resolver single-flight 启动。故障 admission 使用每个 host 的单调代际；健康探针开始前记录 pending generation，只能提交相同 generation，迟到探针不得清除较新的故障。删除无读取方的旧 workspace registry，窗口 Host 的生命周期及插件 admission 仍由现有唯一所有者管理。

恢复产物中的私有协议常量仅在 vendor 边界映射为稳定别名，不改变原协议字符串。宿主或截图实现变化不能重写原生/SDK 分发 ZIP；截图 authority、原始 raster 邻接、完整解码和最新帧门禁必须继续接受真实语料验证。

## 桌面与插件升级兼容

旧 0.6.5 的清单声明 Electron 41.0.3。新桌面升级前必须验证旧完整包在 44.7.0 上的原生加载和运行时契约；只有有实证的兼容组合才能放入兼容规则，不能以版本比较或哈希单独代替 ABI 验证。未通过的组合保持明确的不兼容错误，不能先把 44 专用插件装入旧桌面。升级方案需要覆盖已安装/已启用/已禁用、失败回退、重启恢复，并保留用户的单一启停状态。

## 运行时校验的失败原因码

已安装运行时校验（`resolveInstalledComputerUseRuntime`）失败时抛出 `ComputerUseRuntimeError`，携带稳定的原因码，供宿主向设置页说明失败原因；调用方按 `code` 归类，不匹配提示文本，并用 `isComputerUseRuntimeError` 判定（同时容忍被打包成多份模块的情况）。

- 原因码集合与触发条件由 `packages/services/src/cua-permission-broker/computer-use.spec.md` 的「运行时状态与失败原因」定义，校验处只负责产生。
- 既有中文提示保持原措辞；`details` 只携带版本事实（`pluginVersion`、`minimumClientVersion`、`requiredElectronVersion`），不含本机路径。
- 文件系统读取失败统一归为 package_unavailable；运行时清单与插件描述的解析失败分别归为 manifest_incompatible 与 package_invalid；原始错误只保留在 `cause`，不进入 `details`。
- 判定标准、完整性清单与 Electron 兼容规则不因加入原因码而改变，原因码只改变失败的表示方式。

## Windows 光标会话收尾

Windows desktop-local 使用当前窗口现有 helper 的父子 IPC 投递原 CLI 会话生命周期事件，不使用临时开放的 Windows permission broker 增加控制接口，不启用 macOS PiP。原事件的 sessionId、turnId、eventId、sequenceNumber 必须原样贯穿；用户取消依据实际 TurnComplete(resultType=cancelled)，不能以自然淡出或按钮点击当终态证明。

当前 helper 的 Generation、child、stop epoch 是传输唯一所有者。事件不能触发启动或重启；无 helper 明确跳过，旧0.6.5未广告该能力则 unsupported。终态清理不能因插件刚禁用而跳过，A结束只隐藏A、关闭只移除A，不影响仍活跃的B。stop/exit使待回执失效，旧child回执不能提交给新代，也不重发终态。

helper 的私有IPC接受turn-started/turn-ended/session-closed及独立的runtime-retired严格消息，委托已有会话协调器；不建立另一份会话状态，不在公开named pipe注册新方法。仅可信Windows入口在协调器没有active turn且lastTerminalTurnId不是该turn时接受原始turn-ended，写原turn tombstone并调用原ghost收尾；closed、重复、旧序号仍拒绝；不同active turn仅在同一次已确认原生派发归属匹配时可收尾。PiP presentation native函数调用必须为零，原native字节不变。

物理 Runtime 退役和逻辑会话永久关闭分别处理。Runtime 的只读 incarnation 和进程内 creationOrdinal 由现有 owner 产生，Host 必须先核当前 client/source 和代际；不能用模型参数、随机 turn ID 或任意新 UUID 换代。传输在发送前同步执行本机 isCurrentSource，闭包及 creationOrdinal 不进入 IPC；同一个 Windows Host 的 transport 以一个单调 bindingRevision 计数传输绑定，不能因 tracker.clear 重置。helper 只在原 sessions 记录中增加 incarnation、bindingRevision 和 retired，首次绑定保留已经发生的 capture；同 incarnation 不重置序号，新 incarnation 的明确绑定仅重置协调器的代际序号、turn 和 pending capture，不操作 native。

runtime-retired 必须来自全部所属资源真正释放成功后的原始事件，复用原 ghostSessionTurnEnd 隐藏本会话光标并标记该物理代退役；不得调用永久 tombstone 的 ghostRemoveSession。退役后的同代 turn/capture 拒绝，明确的新代可以恢复同一逻辑 sessionId。只有真实永久关闭事实才沿 session-closed 调用 ghostRemoveSession，closed 墓碑不因新 incarnation 复活。首次或新代绑定都不清原生组，避免误删先于绑定抵达的新 capture。

跨通道收尾必须依据同一次已准入原生请求的归属。真实 Runtime 的只读 runtimeIncarnationId 经 MCP 命名空间、REPL 主线程账本和 Computer Use runtime 白名单进入原 pip_session_context；Worker 或顶层元数据自报值不采信。helper 在原请求 AsyncLocalStorage scope 保留 session/turn/inc，在 capture 已提交及原 GHOST_SESSION_SCOPED_METHODS 派发边界写原 sessions 记录的 nativeRequestOwner；该事实不是成功回执或准入权限，不切换生命周期 owner，不增加 Map。旧 turn-started 不能覆盖它，首次/新代 binding 也保留它。Windows 私有 turn-ended 只有同 inc 同 turn 才调用原 hide；runtime-retired 只有同 inc 才 hide，与最后业务回合是否使用 CUA 无关。无动作或缺失可确认 inc 时保守不执行跨代 hide；真正 closed 仍永久 remove。Mac 默认路径不改。复用旧 capture ref 直接 move 必须记录当前上下文；同步拒绝/异步失败也保留已派发事实，由本新回合真实终态完成清理，不依赖迟到旧 hide。

验收覆盖真实产品默认fork IPC、同child关联回执、无helper零启动、旧包unsupported、关闭后pending拒绝、旧回执不重发、A/B和禁用后清理、原取消原因、冷终态/重复/乱序，以及Terra对新完整候选的真实SDK和产品事件路径。SDK/helper 改动一律发布为新版本（0.6.7 起），0.6.5、0.6.6 与 0.6.7 的 ZIP 不可重建覆盖。

## 0.6.7 修复版

0.6.7 从同一份固定输入重建，只替换 TCode 适配层：随包 SDK 的失败码归类（含相对原版新增的 `INVALID_ARGUMENT`）、按文字选择只用最近一次观察的元素文本（文本输入类动作之后须先重新观察，否则 `STALE_STATE`）、Windows helper 的 TCode 自己窗口守卫与品牌、桥接程序的后台选择文本置前保护、技能与文档的引导语句和使用约束。原生模块字节与 0.6.6 相同，来源、最低客户端 0.0.18 与 Electron 44.7.0 不变。适配实现位于 `scripts/computer-use/adapt-*.mjs`，各自以原版文件哈希为前提并要求锚点唯一；行为规则见 `packages/services/src/cua-permission-broker/computer-use.spec.md` 的「0.6.7 修复轮」，构建与发布流程见 `docs/computer-use-release.md`。0.6.7 的 ZIP 已作为 `distributionRepair` 固定在 Git 分发基线，字节不再改变；登记到正式 Hub 另行授权。

## 验收

任务 QA 位于 `.agent-runtime/upstream-sync-3.17.2/qa/plugins`。验证固定输入完整性、精确补丁锚点不符失败、系统编译器生成桥接、原生字节保留、真实 bundle 加载、旧 0.6.5 → 新 0.6.6 完整包安装升级、篡改保留旧版、运行中 DLL 释放与同会话恢复。最终 Windows x64 安装包执行真实电脑应用、中文/emoji UTF-16 选区、读取确认与用户中途更改剪贴板、多会话光标、结束/取消/切窗以及零外联验收。未授权上传生产 Hub。
