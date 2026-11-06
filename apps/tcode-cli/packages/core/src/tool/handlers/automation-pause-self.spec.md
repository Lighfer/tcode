# 自动化执行轮自暂停

CronPauseSelf无模型可控字段。唯一目标来自Host调度准入显式注入的automationId，贯穿CommandInbox、排队提升、流式/非流式工具执行；inputId/queryId前缀及工具denylist只能继续用于原有防递归限制，不能提升为暂停目标。普通轮调用及模型传入id必须拒绝。保留CronCreate/Update/Delete的自动化执行轮防递归边界。

Host沿既有automation反向请求与当前workspaceIdentity归属，把暂停命令交给原AutomationService/Repo。数据库只将同工作区内enabled且active的任务原子改为paused/disabled；重复暂停、completed/failed/不存在返回false，不覆盖终态，不修改runCount或nextRunAt。用户恢复仍走既有setEnabled(true)，运行中任务正常结算不得把paused改回active。

```mermaid
sequenceDiagram
  participant Host as 既有调度所有者
  participant CLI as CommandInbox与Runtime
  participant Tool as CronPauseSelf
  participant DB as AutomationService与任务库
  Host->>CLI: 已准入输入与显式automationId
  CLI->>Tool: 当前轮不可由模型改写的身份
  Tool->>Host: automation/pause 当前身份
  Host->>DB: 当前工作区内条件暂停
  DB-->>Host: 实际是否变更
  Host-->>Tool: paused真实结果
```

旧Host缺少automation/pause返回可识别协议错误，不伪造成功或退回普通update。Desktop连续和Web可恢复共用同一Runtime/任务库所有者；取消或重连不另造调度状态。验收覆盖真实executor目标/次数、busy排队提升与流式传递、实际SQLite条件写/跨identity/重复/终态/恢复及原防递归用例。
