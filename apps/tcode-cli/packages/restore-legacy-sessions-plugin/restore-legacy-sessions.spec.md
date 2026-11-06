# 旧会话恢复的工作区身份

## 范围与所有者

恢复脚本只把用户明确选择的ACP快照写入现有任务索引和CLI会话/消息表。脚本不启动旧运行时、不导入执行授权凭据，也不决定新的项目身份算法。工作区准入和项目身份升级由现有Server/App/SessionStore负责。

本插件从0.0.18首次提供实际恢复脚本，0.0.16分发不包含此插件。工作区身份写入契约适用于0.0.18起的恢复输出；不为未发布实现产生的错误记录新增兼容迁移，也不能把任意旧目录hash当成真实workspaceIdentity放行。

## 持久化契约

- `workspacePath` 是文件操作路径，来自旧快照明确的meta.workspacePath。
- `workspaceIdentity` 是隔离身份，快照显式提供时保存原有合法字符串；没有提供时使用本地路径fallback，不凭来源目录构造身份。
- CLI的session.workspace_id只写`plan.workspaceIdentity || null`。`basename(dirname(snapshotPath))`产生的workspaceHash仅是旧快照布局标识，不能写入session.workspace_id。
- workspaceHash继续保留原有任务元数据用途；任务索引仍以workspaceIdentity的非空值或workspacePath作为workspace_key，不能顺带重排已有数据。
- 旧project_id继续作为legacy来源写入。脚本不复制第二套SHA-256 v2算法；通过真实工作区准入后，由唯一SessionStore按其事务合同升级。
- 不写session_entry、EXECUTION_STATE或permission_full_access；普通meta、消息和tool.raw只作为历史，不是授权证明。未知来源数据不能授予项目权限或full-access。

## 时序与失败

```mermaid
sequenceDiagram
    participant Snapshot as 明确选择的旧快照
    participant Script as 恢复脚本
    participant DB as 原SQLite存储
    participant Server as 原Server与Runtime
    Snapshot->>Script: path与可选真实identity
    Script->>DB: 创建可恢复备份并开启原事务
    Script->>DB: session.workspace_id=identity或null
    Script->>DB: 保真写入任务/消息/parts并提交
    Server->>DB: 读取恢复记录并核工作区归属
    Server->>Server: 唯一Store按原合同升级项目ID与安全恢复
```

备份、WAL、重复恢复、新增消息保护、任务pin/archive/title和消息线程规则保持原有语义。真实identity不匹配必须继续拒绝，不能因为这是恢复数据而跳过Host/Server guard。准入失败时不猜认领、不改project授权，不通过覆盖已有新会话来修复。

## 验收

使用隔离数据执行真实旧snapshot→正式restore脚本→原Server/Runtime恢复和续发，并核对以下场景：

1. 没有workspaceIdentity的本地快照，来源目录名是任意旧hash；保存后workspace_id为null，原路径能恢复，历史可读并能继续回合。
2. 显式workspaceIdentity与来源目录hash不同，保存实际identity；同identity可恢复，外来identity仍被拒绝。
3. workspaceHash来源元数据保留，消息、parts与原snapshot字节不变，不导入执行授权entry。
4. 不能只检查数据库字段就宣称可恢复；真实协议恢复和续发结果、正常退出必须另行记录。

已发布插件字节保持不变；修复以新分发版本提供，不能覆盖正在运行的产物。
