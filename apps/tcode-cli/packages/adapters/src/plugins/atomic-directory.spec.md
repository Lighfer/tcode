# 插件目录原子切换与临时文件锁

插件激活仍由原activateDirectoryAtomically及authority transactionId所有。准备结束后才创建提交标记，单写入者预留、备份、权威文件提交、finalize及rollback顺序不变。

Windows实测中，复制及清单写入已全部完成、没有本进程未完成文件操作时，目录rename仍会返回EPERM，目标未创建、旧数据保持。文件级持久化已经提供共享renameWithRetry；插件目录和原子文件切换复用同一公开Node工具，采用既有50/100/200/400/800ms有限重试及EPERM/EBUSY/EACCES集合。其它错误立即失败，次数耗尽保留原错误并走原回滚，不以复制替代rename。

重试只处理操作系统文件锁，不改变准入、authority或进程所有权；不新增等待另一业务所有者的超时。提交点之后仍完成提交或回滚，不能因取消丢失备份。

```mermaid
sequenceDiagram
  participant Install as 原插件安装流程
  participant Atomic as 原目录事务所有者
  participant FS as 共享文件操作
  participant Authority as 原权威文件
  Install->>Atomic: 准备完整目录
  Atomic->>Atomic: 单写入者预留与transaction标记
  Atomic->>FS: 原子重命名
  alt 临时文件锁
    FS->>FS: 既有有限重试
  end
  alt 重命名成功
    Atomic-->>Install: 返回原事务
    Install->>Authority: 原transactionId提交
    Install->>Atomic: finalize
  else 失败或后续写入失败
    Atomic->>FS: 原备份恢复
    Atomic-->>Install: 原错误
  end
```

验收：一次临时冲突后成功；重试期间第二写入者被拒绝；冲突持续时旧目录恢复、标记及预留释放；非锁错误立即抛出；真实Hub插件安装及更新多轮复测。测试与故障注入均位于.codex-runtime，诊断注入不得算作产品通过证据。
