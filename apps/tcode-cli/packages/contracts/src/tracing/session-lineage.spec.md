# 派生会话的内部根身份

TraceContext 的可选 rootSessionId 表示派生链的顶层会话，由 Runtime/工作流创建子会话时写入，后续子上下文继承。顶层上下文继续允许缺省，旧调用方无需新增字段。它用于 MCP 根会话隔离和可信内部关联，不替代 workspaceIdentity、sessionId 或 owner/lease，不从 Worker 自报值获取，不进入互联网遥测或会话能力上报。

createChildTraceContext 保留显式 rootSessionId，否则继承父值。子代理首次派生时以 parent trace 的 rootSessionId 或父 sessionId 为根；冷恢复仍使用本次父链，不从历史工具参数信任根身份。
