# 可视化线协议

复用 ZCode 的纯协议模块。引用只标识执行 Host 输出根内的文件，不自动授予文件、MCP 或原生权限；路径由 Host 验证。状态按 workspaceIdentity/session 隔离，替换快照有 16 KiB 限额，只有有界 modelContent 可进入非可信模型材料。

tweak 注册、更新、销毁和 ACK 使用同一页面 owner。每个注册最多 12 个类型化控件，最多 64 个活跃注册，目标和注册 ID 必须匹配。页面状态变化不自动提交正文，后续消息走原会话准入。新增测试在 .agent-runtime/upstream-sync。
