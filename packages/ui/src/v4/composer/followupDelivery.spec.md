# 运行中输入投递与提示

交互设置是默认投递偏好，不能用异步 CAS 的投影当作点击时的最新用户意图。统一纯解析器根据设置、运行阶段和附件推导默认 delivery、placeholder 与原因；点击提交前冻结 requestedDelivery，Enter/按钮同路径，修饰键保留 queue→startNow、guide→queue。旧设置未加载时才兼容 snapshot 配置。

无历史显示新任务，有历史空闲显示追问。处理中 queue 显示“继续输入以排队后续修改”，guide 纯文本显示“继续输入以引导当前任务”。附件/压缩/目标验证只能排队，明确解释原因。没有后续工具边界或中断时的原地转投按权威 queue delivery/fallbackReasonCode 展示，不能把 accepted 当 guided。

CommandInbox/Core 是 accepted input 的唯一 owner，发送显式偏好不绕过 compact/verifier/attachments/held queue/owner lease/stale run 门禁。配置 CAS 保留做会话偏好投影，但失败或投影迟到不能静默把普通 guide 降成 queue。失败保留可重试草稿，未知 ACK 不另造输入重跑。

```text
设置+输入 → 提交快照 → CommandInbox → Core 当前阶段裁决 → 权威事件 → UI
desktop continuous ──────────────────────────────────────┤
mobile snapshot/replay ───────────────────────────────────┘
```

验收包含快切快发、延迟/失败 CAS、旧投影、预热、运行中/工具中/完成、附件/压缩/验证、无工具边界/中断、已有 queue 与 guide、停止/重连/重启、默认与修饰键；用例与证据在本任务 .agent-runtime。
