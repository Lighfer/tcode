# MCP 交互页面协议

复用 ZCode managed 模块和公开契约。Agent 当前 MCP 实例拥有页面能力和工具终态，所有请求关联 runtimeId、generation、token、appIdentity、workspaceIdentity 和会话。Host/UI 不能绕过 Agent 权限或把旧实例结果交给新页面。

资源校验 MIME、大小和来源；订阅、工具、sampling、页面工具与取消沿同一当前实例。只读、隐藏、reload 和销毁有明确授权与撤销。Desktop 本地页面完整接线，不支持的 Web/远端环境使用普通工具卡，保持原恢复链路。

验收目录 .agent-runtime/upstream-sync/qa，覆盖握手、各能力、拒绝/取消、失效实例、跨身份、容量和资源释放；服务桥和 UI 通过公共 contract，不能直接读 Repo。

## 页面后台执行

只有实际资源显式声明`_meta.ui.backgroundRetention=true`，宿主才可为当前sandboxId/initId保持可逆的后台执行。缺省、false或无效值沿普通页面节流；工具级元数据不能冒充资源声明。执行活跃通过现平台端口传递，Main仍校验窗口owner与代次。失活、关闭或新实例替换后撤销旧代次，不改变窗口或其他页面的节流，也不新增网络授权。

## 页面网络规则

额外联网默认关闭。个人设置只接受完整的 HTTP/HTTPS 源地址（协议、主机、可选端口），不接受通配符、路径、查询、片段、账号或密码。开启时须至少配置一个源地址；请求同时满足用户允许列表与资源声明的 CSP。WebSocket 按同主机和端口对应的 HTTP/HTTPS 源校验。

项目所有者于 2026-10-13 确认，插件页面可直接访问用户明确配置的内网 HTTP/WS 源。资源声明归一化接受 HTTP/WS，网络守卫仍按设置与 CSP 的交集逐次检查。MCP guest 为该能力允许混合内容，但保留 webSecurity、contextIsolation、sandbox 和禁用 Node；Gen UI guest 不开放混合内容或额外网络。局域网浏览器权限只为当前有效的 MCP 插件 iframe、已开启且存在有效声明的网络源提供；未知权限、后台 worker 或无法验证的 frame 保持拒绝。网络开关关闭、代理变更和实例撤销后，旧请求不能继续发送。

Main 沙箱适配器在每次请求时读取现有设置所有者；读取或代理配置失败一律取消请求。窗口或实例失效后不放行旧请求。更改代理后先配置该 partition 并关闭旧连接，再允许请求。Gen UI 固定脚本仅重定向到随包的已校验资源；缺失不能回到互联网下载。设置关闭后，已打开的页面也不能继续发网络请求。

代理配置等待期间若代理字段又被修改，本次请求必须取消；它不能使用旧代理绕过用户的新设置。下一次请求根据最新设置重新配置 partition，配置完成且再次检查设置仍一致才可发送。

网络策略更新不直接重载已有 guest。Main 先暂停请求、配置代理和新策略，撤销 MCP 登记并等待旧文档停止，再向所有受影响窗口发出不含设置内容的失效事件。窗口唯一页面所有者清除旧 MCP 页面，现有 hook 按原 prepare 入口重新创建当前可见页面；新登记使用新的凭证和 CSP。Gen UI 登记及页面保持不变。注销后仅允许导航到 about:blank 清空旧文档，不能利用注销状态打开其他地址。

页面登记与网络策略更新共用 Main 所有者的串行入口。登记读取设置后不能越过更晚的策略更新，旧读取也不能覆盖新策略；更新后的登记重读当前设置。释放文档与窗口通知不新增设置副本或独立请求队列。

生产日志只记录资源状态、权限结果和生命周期，不记录页面任意控制台正文、完整 URL、查询参数、CSP 地址清单或用户内容。页面脚本错误保留客观事件提示，具体页面内容通过受控调试查看。

## 清除浏览器数据后重新打开

清理由 Main 沙箱所有者执行，与登记、网络策略更新共用串行入口。调用时立即封闭新登记；并发清理复用同一个进行中的操作。先撤销所有窗口的 MCP 和 Gen UI 登记，等待所有旧文档停止，再清除当前及历史浏览器分区的存储和缓存。清理成功才解除封闭并向窗口发出浏览器数据已清理事件；失败保持封闭、向调用方报告错误，用户可重试清理。

窗口页面所有者收到成功事件后撤销全部旧页面及未完成 admission，清除 MCP 的内存 widgetState。现有挂载入口重新获取全新页面，不复用旧句柄、旧端口或旧文档。Gen UI hook 根据同一成功事件重新获取页面；网络策略更新仍只撤销 MCP 页面。清理浏览器数据不删除插件业务文件、会话生成的 HTML 或 Gen UI 服务管理的持久会话状态，它们不属于浏览器存储。
撤销页面时同步释放窗口所有者的容量槽位，旧实例异步释放的迟到结果不得影响新实例。即使清理前已使用全部 64 个槽位，清理后也能接纳新页面，不等待旧页面的 RPC 释放答复。

验收覆盖清理进行中拒绝登记、并发清理、存储清理失败与重试、成功后同一进程重新登记、所有窗口通知、两类页面及排队 admission 的撤销，以及真实 Electron 中 localStorage、IndexedDB 和 cookie 为空、旧 frame 已销毁、业务文件保留。

```mermaid
sequenceDiagram
  participant Caller as 清理入口
  participant Main as Main 沙箱所有者
  participant Pages as 各窗口页面所有者
  Caller->>Main: 清除浏览器数据
  Main->>Main: 立即封闭登记 串行撤销并停止旧文档
  Main->>Main: 清除分区存储与缓存
  alt 清理成功
    Main->>Main: 解除封闭
    Main-->>Pages: 浏览器数据已清理
    Pages->>Pages: 撤销旧页面与内存快照
    Pages->>Main: 原 prepare 入口登记全新页面
  else 清理失败
    Main-->>Caller: 明确错误 保持封闭 可重试
  end
```

```mermaid
sequenceDiagram
  participant Setting as 设置所有者
  participant Main as Main 沙箱所有者
  participant Pages as 窗口页面所有者
  participant Agent as MCP 实例所有者
  Setting->>Main: 保存后更新策略
  Main->>Main: 暂停请求 配置代理 更新策略
  Main->>Main: 撤销旧 MCP 登记 停止文档
  Main-->>Pages: 页面失效事件
  Pages->>Pages: 清除旧 MCP 页面
  Pages->>Agent: 沿原 prepare 入口打开新实例
  Agent-->>Main: 当前凭证与资源登记
  Main-->>Pages: 新句柄与 CSP
```
