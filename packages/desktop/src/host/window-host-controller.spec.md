# 窗口任务路由与修改结果

窗口 Controller 负责按原 attachment、工作区身份和任务 ID 验证与转发修改，持久化事实仍由对应的任务服务和 TaskIndexRepo 拥有。任务列表可以叠加现有 sessions-index 活动，用于运行状态、标题和更新时间展示。

置顶、归档和未读修改必须返回原任务服务在持久化后返回的元数据。列表展示投影中的 updatedAt 可能来自活动时间，不能替代数据库版本，也不能用于认领或清除未读 marker。修改完成后仍按原路径刷新列表投影，不新增状态写入者。删除和打开、恢复操作保留既有结果语义。

```mermaid
sequenceDiagram
  participant UI as 界面
  participant Controller as 窗口路由
  participant Task as 所属任务服务
  participant DB as 原任务数据库
  UI->>Controller: 完整任务地址与修改
  Controller->>Task: 验证所属 attachment 后转发
  Task->>DB: 原写入事务与版本比较
  DB-->>Task: 持久化结果
  Task-->>Controller: 原元数据与精确未读标记
  Controller->>Task: 刷新原列表投影
  Controller-->>UI: 原修改结果
```

验收覆盖活动时间与数据库更新时间不相同、完成后失焦补记再聚焦精确清除、旧 marker 竞争、置顶归档结果，以及错误远端身份不得执行修改。所有新增测试放在本轮运行目录。
