# 会话文件变更摘要

## 行为

时间线变更摘要继续展示按文件审阅、打开预览与撤销；状态面板与 Last turn 审查共享同一份 `latestFileChanges` 和明细查询。

- 入口只在会话、消息身份、命令回调和可审阅 patch 都可用时启用；没有可审阅 patch、读取中或读取失败时保持禁用。
- 点击不触发展开或父级点击；以本地 `agent-turn-review` 协议传入全量可见 items、格式化 patch、会话与消息身份、工作区路径及 `workspaceIdentity`/`workspaceRemoteSessionId`。
- 状态面板接入 `latestFileChanges` 时展示最近一轮文件变更摘要和“查看全部变更”，不读取整仓库 diff；`discontinuous` 标记独立修改片段，`checkpointMissing` 项没有可审阅 patch 时不生成入口。
- Last turn 审查从当前会话的 `latestFileChanges` 读取权威摘要与全量轮次明细，并绑定当前 `workspacePath`/`workspaceIdentity`/`workspaceRemoteSessionId`；读取中、失败与过期 revision 重试沿用现有恢复路径，不能用当前工作区全部改动替代。
- 文案沿用现有 `chat.statusPanel.viewAllChanges`、`chat.changeSummary.latest`、`chat.changeSummary.separateEdits` 与 `sidePane.review`，不新增语言键或另一套打开路径。

## 验证

覆盖多文件列表、空 patch 禁用条件、仓库/会话/工作区身份透传、状态面板接线、Last turn 来源转换、不连续与缺失 checkpoint 语义。
