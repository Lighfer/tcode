# 工作区MCP声明审核与撤销

工作区直接声明和目录插件的执行信任由CLI的声明摘要与授权记录持有。UI只展示后端返回的workspaceTrust审核投影：来源路径、脱敏后的声明、declarationDigest和真实trusted值；不重读原始配置、不把启用开关视为信任、不凭Hub名称或本地安装状态判断可信来源。

MCP设置行展示待信任/已信任状态，提供审核批准和撤销。确认框沿既有唯一ConfirmDialogStore持有当前请求，展示可滚动的脱敏JSON；旧调用方缺省行为不变。目标工作区、服务或页面失效时只取消本次确认，不能结算后来打开的其他弹框。复制代码/取消按钮上的Enter保持各自按钮语义，不触发批准。

批准/撤销携带实际工作区、workspaceIdentity、serverName、后端declarationDigest及用户选择。确认后、发送前再次核对原目标；后端拒绝声明变化或无能力时显示失败，不乐观写trusted。返回后仅当前目标重读后端配置/状态，不把A的完成结果应用到B。初始或新声明未批准时，即使配置enabled也不能显示已连接；untrusted作为独立待审状态，保留真实失败诊断。

MCP批准与Hook批准互不代替；官方账号/MCP惰性守卫不改变。Hub内置、用户和插件来源是否可信仍由实际后端来源校验，UI不扩大白名单。远端沿现有服务解析/identity链路，不加入SourceServer或新的Host。

会话输入区沿后端workspaceMcpAdmission显示待审核图标；已读/忽略仅为Renderer展示状态，以工作区identity、会话和声明bundleDigest隔离，同一会话多个pane订阅同一展示记录。忽略不批准连接，声明变化重新提示。去审核使用现有设置导航意图固定到原工作区MCP分区，不发送Hook命令，也不依赖设置页先前目标。

## 验收

- 真实后端review来源/脱敏声明完整呈现，待信任行不能伪显示已连接；批准/撤销成功后重读真实状态。
- 确认前切目标或卸载不调用决策；确认后请求已发送时切目标，原结果不刷新新目标；A→B→A也撤销旧确认。
- 声明摘要变化、拒绝/失败、旧目标缺能力均可识别，不写本地trusted状态。
- ConfirmDialog旧调用兼容，Abort只取消原请求；代码复制按钮Enter不批准，长JSON与路径滚动时标题和按钮可操作。
- MCP/Hook独立，Hub真实来源与社区声明区分，官方MCP守卫继续通过；实际Agent连接、撤销及声明变化由运行时集成与最终PC分别验收。

```mermaid
sequenceDiagram
 participant UI as MCP设置投影
 participant Dialog as 原确认框owner
 participant CLI as 声明/授权唯一owner
 UI->>Dialog: 原目标+脱敏声明审核
 alt 目标失效或取消
 UI->>Dialog: Abort本次请求
 Note over UI,CLI: 不发送批准
 else 用户确认且原目标仍有效
 UI->>CLI: identity+server+declarationDigest+选择
 CLI-->>UI: accepted或真实拒绝原因
 UI->>CLI: 仅当前目标重读投影
 end
```
