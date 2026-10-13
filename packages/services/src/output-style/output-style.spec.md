# 响应风格

复用 ZCode OutputStyle 类型、服务契约和 Markdown 管理逻辑，接入现有 Core outputStyle 消费。目标 Host 风格服务拥有文件，现有设置 owner 保存 active style；UI 经 hook 管理草稿，不保存第二份 active style。

默认风格不注入提示。仅提供有实际提示内容的自定义样式，创建、编辑、删除、导入和选择均可操作。上游空 Explanatory/Learning 定义不能声称已有行为。文件位于 TCode 配置根的 output-styles，使用安全 ID/文件名、目录校验、异步原子 IO；第三方 Claude 配置只显式读取导入。

正文提交前解析并冻结风格内容，沿原 CommandInbox 和配置屏障准入。当前回合不改写，排队消息保留提交快照。发送前选择失效明确阻止，删除当前有效样式后未来草稿回到默认。重启、远端 Host 和同路径不同身份遵守原隔离。

SSH、WSL、Docker 设置页及执行服务读取同一远端风格所有者，不能在桌面用远端路径访问本地文件，也不能向远端提交桌面的 active ID。显式文件导入由桌面 Host 只读选中的普通文件，校验大小后传送正文给目标风格服务；目标仍经同一解析和原子写入口创建独立 ID。界面使用成功变更事件重读投影，事件不携带第二份可写状态。导入选择、写入、读取失败均可恢复，同一界面同时只接受一个管理操作。

设置页的响应风格入口保留当前工作区 ServiceProvider，不强制覆盖为本机服务；浏览器页面网络设置仍归本机 Main。两个入口遵守不同状态所有者。

文件选择也属于导入操作期间，取消不修改风格。界面卸载或切换目标服务后，旧选择及旧读取结果不得写入新目标或关闭新目标的编辑窗口；成功删除才关闭确认窗口。提交快照在等待进程或连接之前进入风格所有者的串行入口，编辑、重试已有输入时保留原快照（包括显式默认 null）。

删除先将普通文件移出可选目录清单，再提交默认选择；文件移动失败不改选择，设置提交失败恢复原文件并返回错误。逻辑删除成功后的暂存清理失败仅记录可恢复告警，不把已提交状态当成失败重试。缺失文件、导入空名称、大小写 Markdown 扩展名和 BOM 均需覆盖。列表加载与失败重试明确显示，切换服务清空旧编辑草稿和删除窗口。Host 对已经携带风格快照的信封同样先校验并复制，调用方后续修改不能改变等待中的已提交数据。

快照随 firstInput/sendText/sendGoalCommand 进入同一准入链，包含安全 ID、名称和提示正文；默认选择用 null 明确覆盖先前风格。重试、编辑和队列提升保留 canonical intent 中的快照。Core 在轮次开始前应用这份快照并重建上下文前缀，子 Agent 继承本轮配置。旧发送端缺少快照字段时沿现有 runtime 配置兼容。

```mermaid
sequenceDiagram
  participant UI as 界面
  participant Settings as 设置所有者
  participant Host as 风格文件所有者
  participant Inbox as CLI 准入队列
  participant Runtime as 会话运行时
  UI->>Host: 选择风格
  Host->>Settings: 保存当前 ID
  Settings-->>UI: 保存结果
  UI->>Host: 提交输入
  Host->>Host: 读取并捕获正文
  Host->>Inbox: 输入与不可变快照
  Inbox->>Runtime: 按准入顺序执行
  Runtime->>Runtime: 应用本轮快照并构建模型上下文
```

验收 .codex-runtime/upstream-sync/qa：实际 system prompt、管理流程、空内容、重名/越界/坏文件、写失败、重启/隔离、快切快发、排队和运行中不变、第三方文件不被改写，以及设置布局。
