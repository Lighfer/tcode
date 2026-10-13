# 工具结果结算与多媒体恢复

Runtime 负责工具终态。复用 ZCode settlement helper，在异步保存之前整批向模型历史提交真实工具结果，集中完成 ToolPart、事件和恢复锚点。同一结果幂等；已执行结果不能因取消、保存失败或迟到消息退回 pending。

文本、图片、视频和文件按原始顺序进入会话 artifact，冷读、fork 和 retry 重新获得模型可用内容。保留 provider 图片限额、会话和 workspaceIdentity 隔离；缺失或损坏资源给出可诊断失败，不能默默用文字摘要替代媒体。

```mermaid
flowchart LR
  Tools[已执行工具结果] --> Owner[Runtime 结算]
  Owner --> History[整批模型历史]
  Owner --> Events[规范终态事件]
  Owner --> Save[异步持久化与 artifact]
  Save --> Restore[冷恢复投影]
```

验收位于 .codex-runtime/upstream-sync/qa：多工具、执行后取消、保存失败、重复/过期事件、pending 清理、多媒体顺序与限额、损坏文件、冷读/fork/retry和支持的模型协议。套餐专用 fallback 不接线。
