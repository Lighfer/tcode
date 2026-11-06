# 远程连接历史的紧凑列表

## 行为与边界

Root 的远程连接管理入口在选择新连接方式的同一步提供历史列表和搜索。每行代表已有历史工作区，显示连接目标、真实目录及当前窗口是否仍有绑定的连接。SSH 按主机、端口、用户和别名搜索，WSL 按发行版和用户搜索，Docker 按容器搜索；目录也参与搜索。

历史记录来自既有 `remoteWorkspaceSessions`，在线事实只读当前窗口 `remoteWorkspaceSessionStore` 的 identity→session 绑定与已注册 session。采用统一 identity helper，不从相同目录推断同一个远端。首次显示时在线在前、再按最近打开时间降序；本次打开期间状态变化不挪动已有行，新记录置顶、删除记录移除。关闭后重开重新排序。

点击行委托 Root 现有重连入口；凭据读取、权限、绑定、旧结果检查仍由原 owner 负责。失败留在当前弹窗并显示实际原因，成功关闭弹窗。列表只保留搜索词、展示排序与本次操作状态，不保存连接或运行时的第二份事实。旧调用方未提供历史打开能力时维持原新建连接向导，不暴露空实现。

```mermaid
sequenceDiagram
  participant List as 历史列表
  participant Root as Root 现有重连入口
  participant Host as 窗口连接注册表
  List->>Host: 只读 identity 绑定及当前 session
  List->>Root: 打开实际 workspace identity
  Root->>Host: 沿既有凭据/连接/绑定流程
  Host-->>Root: 成功或失败
  Root-->>List: Promise 结果
  List->>List: 成功关闭，失败保留实际原因
```

## 验收

- SSH、WSL、Docker 与相同目录的不同 authority 分开显示；历史成功状态不能冒充当前在线。
- 搜索忽略首尾空格与大小写；在线与最近使用首次排序稳定，之后状态变化不重排，新删记录按上述规则更新。
- 行点击传实际 identity；失败不关闭，不把 disconnected 当服务停止，不新增停止或重启常驻服务操作。
- 原向导的连接方式、配置、取消和目录确认路径保留。受控 React 测试与真实 PC 重连、窗口宽高验收分开登记。
