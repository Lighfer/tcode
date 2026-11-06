# 工作区检查点与项目数据清理

GitCheckpointService拥有工作区Git引用与manifest的操作顺序，GitCheckpointStore拥有manifest持久化。项目永久清理只移除应用自有manifest目录，不扩展为删除工作区Git引用或源文件。

同工作区的create、diff、restore、delete以及项目数据目录清理共用现有withAtomicFileLock；锁文件位于checkpoint hash目录的同级，不随目录清理删除，跨Host实例使用同一目录算法。公开service操作从repo IO开始到manifest IO结束全程持锁，store内部不重复获取该锁。锁失败沿真实错误拒绝。

```mermaid
sequenceDiagram
 participant UI as 项目数据命令
 participant Lock as 检查点资源锁
 participant Agent as 该cwd既有CLI
 participant Disk as 记忆与manifest
 UI->>Lock: 获取该cwd锁
 Lock-->>UI: 获准
 UI->>Agent: 检查运行态并清记忆
 Agent->>Disk: 仅空闲且有归属时删除
 Agent-->>UI: deleted或busy/失败
 alt 实际成功
 UI->>Disk: 计量并移除manifest目录
 end
 UI->>Lock: finally释放
 Note over Lock: 后续checkpoint操作此后才能开始repo与manifest IO
```

目录逐个路由到其真实既有Agent；找不到时沿管理进程fallback，不为清理目录启动业务Agent。CLI有在途operation时立即返回可重试失败，不在锁内等待反向RPC。busy或失败不得继续删除manifest，且finally必须释放锁。

验收使用两独立service实例与真实隔离manifest目录：在途创建时清理不能撕裂；清理持锁时新创建等待并在放行后完整保存；CLI busy/失败保原字节且下一操作可以继续。多cwd用两个实际CLI Server验证A空闲/B忙碌与对应真实记忆文件保留。
