# SQLite 会话写入隔离

每个 `SqliteSessionStore` 拥有自己的 DatabaseSync 连接。连接的事务属于整条连接，BEGIN 到 COMMIT/ROLLBACK 之间必须同步完成，不得 await 内部 repository 操作，否则其他会话的成功写入可能被错误回滚。

内部 saveMessage/savePart/messages/saveSessionInput 等同步仓库操作直接返回结果；对外 SessionStorePort 保持 Promise 合同。fork、shared-context import、shared-context transition 和输入 promotion 各自保持原事务、幂等事实与归属校验。

`updateSession` 只更新输入明确拥有的列，不先读整行再覆盖。保留本地 `time_archived`、includeArchived、标题来源条件更新、legacy JSON 成员、message/part sequence，以及 `time_updated = max(...)` 的不回退语义。模型用量通知继续在真实写入成功后触发。

项目身份升级复用同一连接的同步事务：精确匹配 session 的旧 project_id、workspace_id、directory、path 后，仅更改该行 project_id，并迁移 session_id 等于该行且 project_id 等于旧 ID 的 input_history。未关联 session_id 的历史和旧 project permission/local_setting 不修改。失败回滚，CAS 冲突不重写新值，不修改旧 schema migration 或校验和。

本组不改变数据库 schema。后续能力复用同一连接和同步事务规则。

验收在隔离 SQLite 上注入 fork/import/transition/promotion 中途失败；失败会话回滚，另一会话成功创建、更新与消息仍存在；成功并发 fork 和重启/新进程读取保持完整。标题、权限、归档与附加目录并发更新互不覆盖。新夹具位于 `.agent-runtime/upstream-sync-3.17.2/qa/runtime`。
