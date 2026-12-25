# 本地模型凭据配置错误

请求装配前解析 Provider API Key：非账号 Provider 缺少 Key、Key 仅含空白，或包含无法写入 HTTP Header 的控制字符/非 Latin1 字符时，在发出网络请求前返回 `provider_not_configured`、`reason=provider_not_configured`、`source=runtime`、`retryable=false` 的本地配置错误。错误消息说明检查 Provider 配置，不包含 Key 原文。

分类入口同时识别真实 SDK 的 `AI_LoadAPIKeyError` 与 Header 凭据编码失败等价载荷，沿 cause 链查找，并保持用户 abort 优先。HTTP 401/403 仍按 `auth_failed` 归因到 Provider，不能被改写成本地配置错误。流式 finish/error chunk 不把本地配置错误重建成供应商业务错误。

验收覆盖边界空 Key、空白 Key、换行或非 Latin1 Key、真实 SDK 缺失 Key 载荷与流式 error chunk、401/403 与 abort 优先级，以及流式失败检测不重建业务码。
