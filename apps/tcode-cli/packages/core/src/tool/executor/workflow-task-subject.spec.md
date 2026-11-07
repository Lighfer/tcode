# 动态工作流运行的展示名

动态工作流运行在三处使用同一个展示名：Workflows 分区的题名、完成通知的标题与 `<description>`，以及对话里的通知行与完成卡（界面直接显示通知的 `originMeta.title`，不再本地化）。展示名由 `workflowTaskSubject` 按固定顺序取第一个非空来源：入参 `description`、快照 `description`、快照 `name`、输出 `name`、入参 `name`、入参 `saved.name`、入参 `scriptPath`，最后才是运行编号。

按名称运行已保存工作流时，模型发出的入参只有 `saved: { name, args }`，归一化后的入参只交给 handler，通知链路读到的仍是原始入参。因此展示名必须能从 `saved.name` 取到，与 CreateWorkflow 契约“`name` 缺省取保存工作流的名字”一致，也与运行记录里的 `name` 一致；显式传入的 `name` 优先于保存名。运行编号只作为所有来源都缺席时的兜底，界面把题名等于运行编号视同无名并换用兜底名。

聊天里 CreateWorkflow 卡片读取展示名的 `readWorkflowName` 使用同一个规则：`name` 缺省时取 `saved.name`，避免启动轮的卡片与完成通知显示不同的名字。

验收：`workflow-task-subject.test.ts` 覆盖保存名、显式 `name` 优先、空白保存名视同缺席、兜底链顺序和运行编号兜底；`packages/ui/test/createWorkflowName.test.ts` 覆盖界面侧读取规则。真实客户端复测“按名称运行已保存工作流”，通知行与完成卡应显示保存名。
