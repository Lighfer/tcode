# 会话状态面板活动汇总

## 行为

状态面板沿用 TCode 现有布局：收起态摘要、Environment、Goal、SessionPlans、Plan、Terminals、Workflows、Agents 分区、目录入口和宽窄窗断点都保留。

- 模型消费 `endedSubagents`、已结算 workflow run、已结束 Bash work、`completedActivityCount`、`failedCount`、`activityStatuses`、`activitySummaryDismissed` 与 `activityAvatarDismissed`，并排除属于 workflow actor 的子代理，避免同一活动重复计数。
- 结果状态由投影事实派生：
  - 有运行项时先输出 `running`；无运行项且有已结束结果时输出 `completed`（`completedActivityCount === null` 时不显示数字，但仍按已知成功状态显示完成）；有失败时追加 `failed` 失败数。
  - 停止只出现在活动明细，不计入完成数或失败数；失败汇总不因空轮清空，新活动开始后按头像边界重置。
  - 汇总行和活动明细输出 `data-activity-summary-state="running|completed|failed"`、失败计数与活动结果；已结束的 agent / workflow / Bash 在当前批次保留展示，新用户输入后按 `activitySummaryDismissed` 收起，已归档身份进入各自目录入口并与当前结果共存；首次完成不提前显示历史目录。
- 活动汇总与失败数保持轻量布局：标签、状态数量与失败图标/数字可换行或截断，不挤压既有分区；1920×1080 与窄桌面（面板 320px 上限与容器断点）均不出现水平溢出，草稿、审批与滚动区域不改变行为。
- 状态面板接收 `latestFileChanges` 与渲染上下文，在文件摘要存在时渲染最近一次文件修改入口与“查看全部变更”；保留 StateSection 中已有 Git review、Goal、SessionPlans 与 Todo 控件。

## 验证

- 模型与组件定向测试覆盖仅运行、仅完成、有失败、运行中带失败、仅停止、完成数未知、空轮保留、新输入收起、目录共存、workflow actor 去重与长标题/窄布局类名。
- 组件测试在 1920×1080 与窄桌面下确认状态属性、失败汇总、已结束项保留与 `status-git-view-all` 接线。
