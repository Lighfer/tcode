# 项目记忆召回与 Dream

移植 ZCode selector、manifest、读取排除、失效/取消和可等待 Dream handler，保留当前记忆服务和只读接口。持久记忆、索引、召回缓存与整理锁分别有 owner，不能把缓存当作已保存记忆。

生产默认仍使用 default-index，语义召回常量关闭；当前项目记忆开关和默认行为保持。Dream 无自动触发器、无新闲时任务，远程/关闭记忆拒绝执行，默认不增加模型请求。直接 handler 按 identity 筛选历史，排除当前会话并满足样本条件；互斥、取消和 stale 写入保护沿上游。

验收 .agent-runtime/upstream-sync/qa：默认请求计数、显式召回分支的结构化输出/预算/排除/坏结果/取消/文件变化，Dream 历史筛选/样本不足/锁/失败/取消/退出/写入一致，多 Host/身份和旧记忆 UI读取。
