# 会话工作模式

WorkMode 为 coding/office，与批准 mode、planEnabled 分离。界面偏好在首次成功提交时经原 CommandInbox 锁定为会话事实；无输入草稿和预热不提前锁定。已锁定后全局界面切换不改本会话，队列、编辑、重试、冷恢复保持同一模式。fork 和侧边子会话继承。旧会话缺字段按 coding 恢复，旧发送端缺字段按 coding 创建。

首发字段、canonical intent、会话持久数据和 snapshot 由原有会话准入/日志链贯穿，不新增 Renderer 可写副本。编辑和 retryTurn 从原 canonical intent 重建提交时保留 workMode、来源和响应风格快照，不能因手工重建字段而遗漏；只更新新命令身份、正文与明确修改的附件。持久事实先于模型请求；ACK 丢失复用原命令幂等。现有会话不能以 sendText 注入不同 workMode 切换角色。

ContextBuilder 保留公共安全/Harness/工具/权限/上下文管理，以模式选择 identity/prefix/工作指引。office 面向文档、表格、演示、PDF、资料分析与整理：明确受众、用途、材料、格式、阶段；保留姓名日期数字单位原话及模板；不编造数据与引用；调用实际可用技能；计算与版式检验；交付真实可用文件；不展示无关代码过程；保留权限和保密。coding 使用 ZCode v4.2.0 的默认身份、代码风格与代码行引用指引。两种模式共用中性称谓、授权确认、上下文延续与已有信息足够时直接行动的规则。office 引用材料时优先定位到页、章节、单元格或幻灯片，桌面环境公告及压缩重述均不带行内代码批注指引。

有效 customSystemPrompt/受管系统角色仍完整替换内置体系，不额外叠加 office。工作流 actor 与专属 subagent 角色不被 office 覆盖。OutputStyle 保持现有合同。子智能体在角色正文与通用说明之间接收一次启动方消息说明。父子代理的任务、工作调整及报告不能代替用户授权。提示词随源码构建，不新增远端拉取和联网默认。

```text
界面偏好 → 首发快照 → CommandInbox/会话首发锁定 → 持久事实 → ContextBuilder
                                              └─ resume/retry/fork
```

参考职责与技能分层：https://github.com/anthropics/knowledge-work-plugins （Apache-2.0）；参考需求保真与来源整理：https://github.com/langchain-ai/open_deep_research/blob/main/src/open_deep_research/prompts.py （MIT）。只借鉴组织方法，不复制第三方提示词或引入框架。

验收核对真实模型请求：首发/预热/旧会话/快切/重启/fork/编辑/重试、自定义角色、风格、工作流、编程与权限不回归。真实效果以合成文档、表格、三页演示、资料汇总的 8 个双模式主任务为限，检查产物内容和呈现。全部用例与证据在任务 .agent-runtime。
