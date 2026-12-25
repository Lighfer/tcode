# 可视化线协议

复用 ZCode 的纯协议模块。引用只标识执行 Host 输出根内的文件，不自动授予文件、MCP 或原生权限；路径由 Host 验证。状态按 workspaceIdentity/session 隔离，替换快照有 16 KiB 限额，只有有界 modelContent 可进入非可信模型材料。

Gen UI 模型状态通过有界的 `genUiContext` 输入元数据传递，不拼入用户正文：按路径排序，最多 100 条、单条 16 KiB、整体 64 KiB，只包含 `modelContent`，不包含 `privateContent`。新输入即使无状态也显式携带空数组；CLI 只在该字段缺失时兼容解码旧尾块，并通过现有 system reminder 在请求组装阶段派生非可信状态提醒。快照随 canonical intent 持久化，排队、引导、编辑重试与冷恢复沿用接纳时冻结的值，不新增独立状态消息。

tweak 注册、更新、销毁和 ACK 使用同一页面 owner。每个注册最多 12 个类型化控件，最多 64 个活跃注册，目标和注册 ID 必须匹配。页面状态变化不自动提交正文，后续消息走原会话准入并受 V4 hello 与执行端 runtime 能力两跳门禁保护。新增测试在 .agent-runtime/upstream-sync。
