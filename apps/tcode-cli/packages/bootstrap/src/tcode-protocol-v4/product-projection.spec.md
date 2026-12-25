# 活动汇总与最近一轮文件变更投影

## 所有权与顺序

`ProductProjection` 是会话快照的唯一投影所有者；`snapshot.activitySummaryDismissed`、`activityAvatarDismissed`、`completedActivityCount`、`latestFileChanges` 都从权威事件日志生成，并通过既有 `state.updated` / `row.*` 增量发布，不新增协议字段。

### 活动汇总

- 随着每个子代理或工作流事件推进，投影在侧表维护全部已观察到的 child / workflow run 状态、结束时间、父消息归属与完成计数；不再依赖有界预览列表重算总数。
- 真实用户输入被接纳（新的 `userInput` row 且 `origin === "realUser"`）时，把当前非运行中的 work、subagent、已结算 workflow double 记入 `activitySummaryDismissed`；空轮、发送失败、审批、排队或系统续跑不推进边界。运行中的活动不进入收起集合。
- 新的后台 Bash 启动（持久工具行 `run_in_background === true` 且 `status === "running"`）、成功 `SendMessage` 恢复回执、新增运行中的 subagent/workflow 才推进 `activityAvatarDismissed`：把上一批已结束身份记入边界，并移除本批重新运行的身份。审批/排队/停止成功不计为启动。
- `completedActivityCount` 统计当前头像边界后成功结束的独立 subagent 与 workflow（不含 Bash，workflow child 不重复计数）；值为 `null` 表示完整历史读取失败，随后到达的完整工作流种子可以恢复准确数字。新活动开始时按新边界重算，空轮保留数字。
- 种子与冷恢复：
  - `seedWorkflowActivityHistory(null)` 保留未知计数；完整种子按 sequence 不被更旧事实覆盖，并把 settledAt 不晚于收起边界的旧 run 归档到 `activitySummaryDismissed` / `activityAvatarDismissed`。
  - `seedSubagents` 合并运行中与 ended 结果、按 child 保留较新终态、恢复父消息归属；已收起边界之前的 ended 结果归档而不重新弹出；合法 ended 预览有界（最多 100 条，标题/摘要按协议上限截断），完整数量仍用于计数。
- 重试、取消、恢复必须幂等：同一 child/run 的重复终态不重复计数，重新运行时撤销旧成功贡献，恢复成功后只按一次计；被 rewind 移除的消息或 row 撤销对应 child 贡献。

### 最近一轮文件变更

- `latestFileChanges` 初始为 `null`，表示最近一个有文件改动的 turnHeader 引用，供状态面板与 Last turn 审查直接读取，不依赖尾部窗口包含该 turn。
- `CheckpointCreated`、`WorkspaceFileChangeSummary` 与 `ModelComplete.fileChanges` 按稳定 user messageId 定位所属 turnHeader；只接受版本号更大的摘要，保留既有终态与 `reverted` 状态，不重新打开结束行。
- 同一事务中的新 turnHeader 或摘要更新按最大 rowId 选择最新轮次；新轮无改动保留上一份；修改后撤销保留记录并标记 `reverted`；conversation rewind 移除行后按剩余行重新查找，不能继续指向被删轮次。
- 连续写入由 core 聚合为首次修改前到最终修改后的净变化；出现外部写入时标记 `discontinuous`，按逐次 patch 展示，不能给出误导性的净 diff。checkpoint 缺失的项保留权威计数与 `checkpointMissing` 摘要，详情查询返回空 patch，不伪造可审阅 patch。
- 冷恢复由事件日志中的 checkpoint、`WorkspaceFileChangeSummary` 与 `ModelComplete` 合成同构摘要，不扫描 Git 工作区；失败轮次没有文件结算事件时保持无摘要。

### 附件展示元数据

- `TurnStarted` 无 `intent.attachmentRefs` 时，`attachments[].sourceKind/messageCount` 只在载荷实际提供时进入 userInput row，不移除既有字段，也不补造缺省值。
- `TurnAttachmentsResolved` 只保留其补充截断事实的职责，不覆盖 `TurnStarted` 已生成的附件展示字段。
- `TurnSteerDrained.drainedInputs[]` 有 `intent.attachmentRefs` 时以 ref 为基准；无 refs 而只有 `attachments` 时，手工回退映射必须同样透传已有的 `sourceKind/messageCount`，旧载荷缺字段时保持缺席。

## 验收

- 定向测试覆盖新输入收起、空轮保留、审批/后台运行不收起、恢复不重弹、重试/取消去重、`completedActivityCount` 为未知/有界预览外计数、workflow actor 去重、冷种子归档，以及文件变更连续/不连续/无改动/撤销/版本回退/checkpoint 缺失/rewind 截断/冷恢复。
- 冷恢复结果与逐事件 live 投影在所有上述字段上一致。
- 附件定向测试覆盖无 intent 的 `TurnStarted`、无 refs 的 drain 回退及其旧字段缺失场景。
