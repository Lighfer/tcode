# MCP 设置探测反向请求归属

MCP 状态进程是管理通道，不是聊天 runtime 的 owner。出站 list 请求在实际发送前登记本次目标地址，重试或进程替换都重新登记；反向 MCP 授权请求只能查询该 client 已登记的目标，不能用回调自报路径创建归属。只保存 workspacePath、workspaceIdentity、remoteSessionId 地址，不保存消息或另一份会话状态。

未知 client、未登记 workspace、同路径不同 identity、相同 identity 但不同 path、非 MCP-server consumer 均在可信来源/凭据解析之前拒绝。注册目标不恢复官方账号功能；默认惰性来源守卫和本地 Hub 约束保持。验收先验证登记与边界，再用真实 service/CLI 进程检查实际反向回调；独立 registry 结果不能冒称完整进程链验证。
