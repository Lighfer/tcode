# Agent 进程树回收

## 所有者与平台边界

`TCodeStdioTransport` 持有实际 `ChildProcess`、spawn 时分配的独立进程组和本轮回收快照。进程查询只提供操作系统事实，`processTreeOwnership` 决定成员是否仍属于这次运行，`processTreeTerminator` 是平台统一入口。Windows、macOS 继续由原等待器观察结果，Linux 适配在 `linuxProcessTreeTerminator` 中串行完成查询、信号和观察，每次调用只有一个结果。Main 不接管这些状态。

Linux 的生产回收路径使用异步文件操作读取 `/proc`，不要求镜像安装 `ps`，也不启动其他系统命令。既有同步查询接口保留兼容，Linux 的 transport、等待式回收、非等待式回收和 force 复核均不得回落到这些接口。Windows 的异步 CIM、taskkill 和绝对截止时间以及 macOS 的现有查询路径保持原契约。

## Linux 身份与读取结果

- 进程身份由 PID、`/proc/<pid>/stat` 的父 PID、进程组以及第 22 字段启动 tick 组成。启动 tick 保留十进制字符串，避免数值精度损失。命令名允许空格、换行和右括号，不按整个文件简单拆列。
- 查询区分存在、已退出和无法核验。文件在扫描期间消失属于正常退出；访问失败或格式损坏不能当作退出。进程表无法枚举，或者已知成员无法读取时，保留无法核验的结果。
- 只把正常解析且身份匹配的成员作为信号目标。旧 PID 被复用、启动 tick 改变、进程组改变时禁止发送信号，不在 force 阶段重新沿裸 PID 认领新进程树。
- 已观察到原 root 退出后，若查询到同号活组长，当前组视为无法核验，不能凭历史 PGID 认领；没有活 root 或已核验原组成员时，不仅凭历史 PPID 扩展后代。
- Linux 的 `Z`、`X`、`x` 状态已经结束执行，不列为运行残留。容器 PID 1 是否回收僵尸由容器环境负责，不能将其描述为程序仍在运行，也不能把不存在的回收动作描述为已执行。
- 无关进程不可读不会自动使已核验的任务树失效；受管 root、已知成员或整个进程表不可读时，必须明确报告核验失败。日志不输出命令内容、环境变量或凭据。
- 每轮内核查询最多等待一秒，沿旧系统查询的单次预算；超时中止可取消的文件读取，晚到结果只属于查询局部数据，不能重新推进清理。本轮一旦无法核验，立即返回失败诊断，不重复查询或强杀未验证成员；下一次显式回收可以重试。

## 事件顺序与失败语义

```mermaid
sequenceDiagram
  participant T as Transport
  participant O as 进程身份与所有权
  participant K as Linux 内核
  participant W as 回收等待器
  T->>O: EOF 前异步保存受管树
  O->>K: 读取 /proc 的关系和启动 tick
  T->>K: 关闭 stdin，等待正常退出
  T->>O: 请求回收并复核原身份
  O->>K: 只向匹配成员或受管进程组发送 SIGTERM
  O->>K: force 时再次核对身份，再发送 SIGKILL
  O->>W: 交付已核验成员和核验失败状态
  W->>K: 异步观察同一身份是否仍在执行
  W-->>T: 剩余 PID；无法核验时附明确状态
```

查询或异步观察结果不得在本轮已经结束后改写结果。观察过程中 force 更新跟踪集合时，旧观察结果失效；同一等待器只有一个结算入口。已接受输入、会话所有者、租约以及 Desktop 连续流和 Web 可回放链路不改变。

`remainingPids=[]` 只有在没有无法核验状态时才表示成功。无法核验但原 child 仍活着时，把它列入诊断残留，禁止据此按裸 PID 强杀；即使没有可列出的 PID，也返回 `identityVerification: "unavailable"`。Transport 将这类结果当作回收未完成，保留重试机会；下一次显式回收可以重新读取此前不可用的快照。

## 验收

1. 没有 `ps` 的实际精简容器中，忽略 SIGTERM 的父子进程经原生产函数回收，返回时都不再运行。
2. stat 命令名含空格、括号和换行仍准确解析；截断数据、无效数字、PID 不一致拒绝建立身份。
3. 退出与扫描竞争、僵尸、已经复用的 PID、退出 root 的已知后代分别验证。
4. `/proc` 枚举失败、受管 root/后代读取失败时不误报成功、不向未经核验目标发信号，异步异常能在有界回收流程中收口。
5. 实际 Docker/SSH/WSL 断开后回收、项目身份兼容及冷恢复继续通过；Windows 的现有回收与完整类型、规范和架构检查继续通过。

依据：[Linux 内核 proc 文档](https://www.kernel.org/doc/html/latest/filesystems/proc.html)、[Linux man-pages 的 proc_pid_stat(5)](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html)。
