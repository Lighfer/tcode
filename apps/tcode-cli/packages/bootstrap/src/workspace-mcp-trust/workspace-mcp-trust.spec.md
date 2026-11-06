# 工作区 MCP 显式信任

用户域授权文件是唯一持久批准所有者，位于当前 Host 的用户配置域，项目 storage.dir 不能重定向它。直接项目 MCP 声明及 `.agents/mcp.json` fallback 按当前实际执行参数、工作目录、来源路径、workspaceIdentity 和服务名计算 SHA256 摘要。初始未批准不 spawn、不请求 HTTP、不执行工具或资源。Hook 批准不授予 MCP 权限。

```text
项目声明 → 只读发现/脱敏审核 → 用户明确批准精确digest → 用户域锁内重读/原子写
实际连接 → 同一authority重验 → 原MCP lease → 共享物理连接
              └→ 未批准/损坏/变更：untrusted，不连接
设置批准/撤销 → 原workspace活跃会话刷新pending投影，不绕过连接准入
```

`inspect` 不连接；`decide` 必须携带当前精确声明摘要，陈旧决定可识别失败；`allows` 在连接及后续工作区请求前重读；`guard` 包住现有整个 lease，不造第二连接池或 accepted 队列。配置替换沿单一 mutationTail，旧握手不能覆盖新声明。工作区来源的后续工具、资源读取、列表、订阅与 ping 重验同一 authority，另一Host或进程撤销后也拒绝新动作；不强制取消已受理在途调用。user/builtin/已验证安装plugin保持原快路径。提示刷新只投影，不授予权限。close/signal 立即使 gate 不可用，退订与资源释放不被执行权限拦截。

明确用户级、宿主内置以及已沿现插件注册/分发路径校验来源的插件保持原语义；不能只按同名 pluginId 判可信。项目 plugins.dirs 不能直接引入可执行插件声明。远程沿远端用户域批准，workspaceIdentity 优先于 path，既有 remoteSessionId、owner/lease 路由保留。

协议新增 `workspace/mcp/trust`：`{workspace,serverName,declarationDigest,trusted}` → `{accepted:true}` 或 `{accepted:false,reasonCode}`；MCP status 可选 `workspaceTrust` 含 digest、sourcePaths、脱敏 display、transport、configuredEnabled、trusted。snapshot 的只读 `workspaceMcpAdmission` 只含 pendingCount、bundleDigest、workspaceIdentity，Desktop连续与Web重放携带相同事实。

验收在任务 QA：未批stdio marker/HTTP请求计数0；精确批准后可连接；args/env/cwd变更和陈旧批准拒绝；损坏授权文件保持原字节且fail closed；同路径异identity隔离；用户/Hub插件不受项目坏邻项拖累；撤销提示与新连接重验；资源请求与App来源均经同一gate；实际Server list/status只读不会接管另一workspace的连接。
