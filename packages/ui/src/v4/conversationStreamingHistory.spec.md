# 长历史流式派生

会话消息、队列、水位及恢复事实仍由原CLI投影与ConversationProjectionStore持有。行窗口的历史/尾轮分区只是按不可变rows数组引用缓存的纯派生，不是第二份消息状态。最后一行所在回合的全部行必须落在尾段；存在交错回合时起点前移，直到历史和尾段的回合不相交，尾段可能包含多轮。

只更新尾轮的delta沿用历史数组引用，在store通知读取方之前登记新分区；新轮、历史行变更、rewind或loadOlder使受影响分区重建。delta行共享从尾部查找，找到全部目标即停。缓存使用WeakMap，不延长行窗口寿命，不更改desktop-continuous与web-remote-replayable的订阅、序号、补帧和owner/lease规则。

回合render unit、插件实例/固定、问题目录、查找、MCP不可用提示和workflow联接等逐帧消费者按历史引用复用，只派生尾段；合并结果必须与既有全量构建逐项相等。没有header的历史轮仍依赖session phase，未结束历史轮仍依赖时钟，插件卡历史仍依赖实际固定裁决，不能把这些输入漏出缓存键。尾轮全被过滤时，历史末项必须按最后一轮重新归一化。

验证包括全量基准值相等、交错轮/空尾轮、纯尾delta历史引用与派生次数、历史编辑/rewind/loadOlder、插件固定和find索引；集成覆盖两种delivery与分屏。性能比较必须同机器、同历史和同回放条件记录，不移用官方Mac测量为本机结果；window数组复制仍有线性成本，不声称所有流式工作均为常数开销。

```mermaid
sequenceDiagram
 participant CLI as 原CLI投影
 participant Store as 原会话store
 participant Cache as rows纯派生缓存
 participant UI as 时间线消费者
 CLI->>Store: 当前epoch/seq的delta
 Store->>Store: 原应用/行共享
 Store->>Cache: 核对delta并登记对应分区
 Store->>UI: 同次通知新snapshot
 UI->>Cache: 按当前rows读取
 Cache-->>UI: 稳定历史引用与新尾段
 UI->>UI: 复用历史、派生尾段、合并等价结果
```
