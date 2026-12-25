# 会话激活归属与资源所有权

会话执行目录、工作区身份和目录来源分别保留原含义。激活或重启既有会话前，先核对活动记录的workspaceKey、workspacePath、workspaceIdentity与remoteSessionId；不匹配时不得先释放原实例。旧无显式身份的本地记录允许目标系统绝对路径规范化等价，显式身份不作大小写或路径推断。项目身份在本地按源仓库路径派生，远程带 workspace identity 时按该 identity 派生；fork 到远程 worktree 与已删除远程 worktree 的冷恢复/冷列表兜底使用同一身份规则，避免与远程项目主目录会话及其它工作区混淆。

持久化辅助会话仅能沿真实parentID链查找项目目录来源；删除、缺父、循环或显式身份冲突拒绝。fork与workflow_parent是独立任务，不沿父链继承。旧WSL路径修复按既有精确形态解释，激活前只读验证，修复持久化仍由原恢复入口负责。目录来源查找不得改变正在恢复的sessionId或消息读写目标。

目录来源和反向workspace路由分别通过runtime/capabilities的Host能力显式协商。只有消费方声明支持时，CLI才在session/requestRuntimePreferences附上directorySessionId与workspace；旧strict消费方仍只收到原sessionId/scope。新Host以当前连接捕获的workspace四字段校验反向workspace，目录查找使用directorySessionId，响应与业务关联仍保留原sessionId。受管worktree会话只把运行执行目录写为worktree cwd：`workspaceRefWithCwd` 对本地与远程 workspace 使用同一规则，保留 `workspaceIdentity`、`workspaceKey` 与 `remoteSessionId`，只替换执行路径 `workspacePath` 为 CLI 所在机器上的 cwd；远程任务不得因 identity 被拒绝，也不得把远程 cwd 当作本机 workspace 路径或改写为本地路径。反向session/requestRuntimePreferences与生命周期归属登记传递的路由workspace必须保留Host连接捕获的工作区四字段，不得用worktree cwd冒充连接workspacePath。同时，本地受管worktree会话的协议出口`snapshot.session.workspace`、`session/list`（含活跃分支）、`state.updated`与`interaction/requestProviderRuntimeHeaders` / `providerRuntimeHeadersCancelled`统一收敛为归属项目workspace（`workspacePath = workspaceKey`，远程会话保持远端路径不变），而运行时`workingDirectory`、`slashCommands`工作目录与`session/releaseUnderDirectory`仍保留worktree cwd。显式ID的session/list可只读返回目录来源，不激活辅助Runtime，也不把父ID当新会话ID。能力探测沿同一client缓存；旧CLI明确不认识该方法时保兼容，其它传输错误不得伪装成支持。

```mermaid
sequenceDiagram
    participant Caller as legacy或V4入口
    participant Owner as 会话物理生命周期所有者
    participant Store as 原持久会话库
    participant App as App资源所有者
    participant Projection as Gateway水合与投影
    Caller->>Owner: 激活或重启(sessionId,workspace)
    Owner->>Store: 只读归属与父链预检
    Store-->>Owner: 真实归属或拒绝
    Owner->>App: 等待旧实例完整释放后创建
    App-->>Owner: 初始化实际完成或明确失败
    Owner->>Projection: 同一record水合
    Projection-->>Caller: ready或failed
```

Gateway只协调水合/投影，不成为第二物理实例所有者；CommandInbox继续拥有已接受输入。资源关闭失败保留retiring句柄与订阅，显式重试只清理未成功资源。EOF由ProtocolRuntimeResources关闭准入、等待在途取得资源，再释放实际句柄；不靠超时伪装完成。池容量回收不得与创建、重启或业务operation lease交错。Desktop连续投递与Web可恢复投递读取同一归属事实。

App关闭成功但record事件缓存等尾部清理失败时，原ProtocolRuntimeResources集合仍保留同一owner；后续显式shutdown重试必须完成该record的真实释放，不能因为App包装已摘除集合而提前报成功。已成功退订的句柄立即清空，后续重试只处理未完成步骤，不重复退订。
