# Composer 编辑态

编辑最后一条可编辑的用户消息与排队消息时都复用底部输入框。更早的消息保留[附件预览](../../../../docs/ui/chat-file-attachments.md)，是否显示编辑按钮由 CLI 返回的 `row.actions.canEdit` 决定。
本模块只拥有发起端 renderer 的编辑态：编辑目标、edit scope 与状态条；不新增权威数据源。

- **单一 owner**：失效只读 CLI 投影（`row.actions.canEdit`、queue item、`queueItem.editLock`）；队列冻结锁由 CLI 裁决，
  本模块只发 `lockQueueItemEdit` / `releaseQueueItemEdit`，提交由 SessionPane 路由到 `editUserQuery` / `editQueueItem`。
- **edit scope**：每次进入编辑态生成新的 scope（`createComposerEditScopeId`），编辑内容只在内存；原草稿 scope 从不被改写，
  退出编辑态即切回原 scope 恢复草稿；提交成功时原草稿换入编辑态的模型与 mode（Plan 不换），由 `useDraftConfigControl` 在同一次渲染合成。
- **应用到其他排队消息**：编辑提交被接纳后，`useQueueConfigApplyPrompt` 按当前投影派生候选项与变化字段
  （`planQueueConfigApply`），只在发起端提示；确认时重算并发 `applyQueueItemsConfig`。
- **时序**：排队消息先等 lock ACK 再进入编辑态；ACK 前切走 task 则立即释放锁。刷新后投影中属于本编辑器（`editorId`，
  sessionStorage）但本地无编辑态的锁立即释放，不使用超时。编辑态在 composer 结算（附件 adopt）后才退出。
- **提交占用**：`ComposerEditSession.submitting` 归编辑态 store 所有，是取消、目标切换、回退处理与状态条共用的同步事实；
  不读取 `optimisticCommands` 或由 effect 回写的 `busy` 来判断提交是否在途。
- **多端**：编辑态不进入 snapshot/relay；其他端只看到 `editLock`。

## 提交等待与取消

```text
提交（发送按钮 / Enter / 修饰键 Enter / 工作区重置请求）
  → ConversationComposer.submit
  → SessionPane.handleSendText
  → 编辑态所有者.runSubmission(scopeId)
      ├─ 同步置 submitting=true；已有提交在途时返回 blocked
      → await handleEdit / dispatchCommand / sendComposerText
      ├─ blocked / confirmationRequired / 异常
      │    └─ 清除 submitting；保留编辑会话与附件，可重试或正常取消
      └─ sent
           ├─ 保持 submitting=true，继续阻止取消、切换目标与回退
           → adopt 并清理本次提交附件
           → onSubmissionSettled(scopeId)
           └─ finishEdit 结束同一 scope 的编辑会话
```

- `runSubmission` 在调用提交回调前同步占用当前 scope；重复提交直接返回 `blocked`，不进入编辑命令。
- 提交在途时，`cancelEdit`、`beginUserQueryEdit`、`beginQueueItemEdit` 与回退处理都读取同一 store 记录并拒绝执行；
  因此不会提前结束 edit scope，也不会触发离开 scope 时的附件清理。
- 成功结果保持占用直到 `onSubmissionSettled` 结束对应 scope；失败、拒绝、待确认或异常立即恢复空闲，保留编辑内容与附件供重试。
- 空闲状态的取消保持原行为：释放排队消息编辑锁、结束 edit scope，由 composer 按未发送规则清理该 scope 的附件。
