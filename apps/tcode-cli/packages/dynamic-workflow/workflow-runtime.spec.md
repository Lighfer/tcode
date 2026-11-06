# 工作流运行与 hole 补全

复用 ZCode analysis/lowering、engine、journal、run service、工具和投影。engine/journal 是运行事实的唯一所有者，UI 和 Main 只显示或转发。旧脚本和旧持久化继续可读。

同 run 的 FillWorkflowHole 串行：读最新有效脚本，编译，检查 hole/站点稳定性及模型绑定，提交脚本和 journal 后释放等待分支。失败不覆盖有效脚本、不释放等待；不同 run 可并行，stale run 不回填。重启和 replay 消费同一已保存脚本。actor 模型、并发、进度、列表和 roster 经原服务接口。

```mermaid
sequenceDiagram
  participant Tool as 补全工具
  participant Queue as 同 run 串行服务
  participant Engine as 引擎
  participant Journal as 持久运行事实
  Tool->>Queue: runId holeId 内容
  Queue->>Queue: 读最新脚本并验证
  Queue->>Engine: 有效脚本和站点表
  Engine->>Journal: 脚本及补全事件
  Engine-->>Queue: 成功后继续分支
```

验收覆盖旧流程、多 hole、同 run 并发、跨 run 并行、编译/站点/模型失败、取消、进程退出、重启、journal一致、actor 模型与并发控制，工具及桌面/Web投影。测试位于 .agent-runtime/upstream-sync/qa。

## ZCode 3.16.2 同步的失败结算

并发治理器与工作流 driver 读取同一模型失败策略。不可重试且策略为 stop 的配额、认证等错误只结束当前尝试并释放槽位，不按 Retry-After 给整个 provider 桶施加长冷却。真实可重试限流仍按原节流规则处理，用户恢复额度或主动重试后可使用原桶。
