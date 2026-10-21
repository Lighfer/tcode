## 同一任务库的启动与业务准入

任务索引、自动化和历史闲时读取仍各自拥有原连接。项目组织迁移只由 TaskIndexRepo 的启动装配发起，不恢复闲时调度，也不修改已发布迁移的 SQL 或校验和。

项目迁移在写事务中异步备份。如果同一事件循环的另一个持库入口用同步 SQLite 等锁，备份的文件操作将无法继续。所有任务库连接的首次初始化按数据库真实路径串行；已初始化连接的业务入口也等待当前尚在执行的初始化。队列不代替数据库锁，跨进程/Worker 仍沿原 SQLite 和 Host 启动等待规则。

路径准入先异步准备父目录并解析真实路径，Windows 使用不区分大小写的路径键。解析失败明确报错，不猜测其他库。内存库不共享准入。失败的启动保留拒绝状态，修复后的显式重试可以替换它；不能让其他连接绕过失败迁移继续写入。

```mermaid
sequenceDiagram
 participant First as 索引启动
 participant Gate as 同库启动准入
 participant Backup as 项目迁移与备份
 participant Other as 其他持库入口
 First->>Gate: 按真实库路径申请初始化
 Gate->>Backup: 执行原初始化及项目迁移
 Backup->>Backup: 写事务内异步落备份
 Other->>Gate: 初始化或业务读取/写入
 Gate-->>Other: 等待原初始化 Promise
 Backup-->>Gate: 提交完成或失败
 Gate-->>Other: 放行或保留原失败
```

测试使用隔离的真实 SQLite 文件验证两个索引、自动化旧入口、已初始化连接、大小写路径、回滚与重试。CLI 会话库使用另一条持库路径，其 constructor/openStartup/Worker 的锁竞争单独验证；任务库测试不替代 CLI 验收。
