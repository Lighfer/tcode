# 分享管理页（web-share-manage）

Web 分享站 `/share/manage`、`/cn/share/manage` 的管理页：在持有分享管理凭据时列出当前设备发布者的分享，支持撤销、恢复、删除、修改有效期与访问权限。在无云账户登录态的浏览器上下文（`getAccessToken()` 为空或服务端返回 401）下，只展示本地引导提示，不提供云端 OAuth 登录入口。

不变量：

- 列表、分页游标、行状态与确认对话框只由 `ConversationShareManageLoader` 持有；服务端响应是唯一事实源，不做乐观更新，不在客户端推算过期。
- 有效期选项的唯一来源是服务端 capabilities 的 `[min_ttl_ms, max_ttl_ms]`，规则与发布端相同（`conversationShareTtlChoices`）；未声明范围或读取失败时不显示有效期分组。
- 同一行的操作串行：进行中禁用该行全部控件；不同行互不影响。
- 404/410（`not_found`/`expired`/`revoked` 不可再管理项）按服务端结论从列表移除；401（`authentication_required`）清理本地凭据并显示无云账户本地说明，不触发云端 OAuth 跳转。
- 首屏请求的响应只在返回时 token 仍是发请求时的 token 才写入状态；任一请求 401 后，迟到的其他首屏响应一律丢弃。
- 扩大可见范围（仅自己 → 凭链接查看）、撤销、删除都必须经过确认对话框。
- 状态卡片与主题切换复用 `share/ConversationShareLandingPage`，错误分类复用 `@tcode/shared` 的 `classifyConversationShareError`。
- 开发态 mock 只经 `mockConversationShareManageClient.ts` 动态加载，不进入生产包静态依赖。
