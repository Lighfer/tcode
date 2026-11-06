# 会话所属工作与资源释放

Runtime 是自身任务、子 Runtime、辅助 Promise、REPL 与浏览器会话的唯一释放所有者。外层 App 保持 execution、MCP 和 SQLite 的既有所有权；必须先等 Runtime 的工作停止，再关闭共享存储。owner/lease、CommandInbox、workspaceIdentity 与投递语义不改变。

App关闭分两阶段。先等待runtime、子代理与两种工作流owner；任一失败保留全部依赖资源，不能用Promise拒绝代替借用者已停。owner全成功后并行释放browser、execution、MCP与broker；该阶段失败保留SQLite。成功释放的资源名只作为当前App的释放事实保留，显式重试只重试失败项；失败flight复位，并发close共享同一次flight。两阶段均成功才关闭owned store；store关闭失败也必须可见、可重试。成功close保持幂等缓存，关闭开始后的准入永久禁止。

Provider Model Runtime自有句柄及当前会话ModelTelemetry包装的shutdown同属第二阶段，不能放在已关闭SQLite或已发RuntimeRetired之后的外层finally。借入的modelAdapter与进程级遥测owner不dispose；会话包装只abandon本会话并沿原合同flush。整个App.close复用facade同一flight与已完成资源集合，provider、telemetry或store失败均不预发退役，重试只再释放失败项。

物理Runtime退役使用独立RuntimeRetired资源事件，不复用永久SessionEnded。每个Runtime出生时持有不可变incarnationId和当前进程内单调creationOrdinal；原事件存储继续分配eventId/sequenceNumber，不伪造或递增业务序号。standalone/child仅在自身工作与浏览器等自有资源成功后发布；App不调用standalone close，而在全部自有资源包括SQLite真正关闭后发布。失败、detach、retain和普通tab关闭均不能发布成功退役。该事件只进Computer Use资源旁路，不更新任务终态、最后活动时间或阻断同一持久sessionId冷恢复。

新消费方通过独立受控能力环境变量启用incarnation旁路；旧Host默认仍收到原严格事件形状。Host先核当前client/未disposed，再按当前源与更高creationOrdinal绑定新代；原tracker顺序状态保存当前代，不新增业务owner。第三生命周期metadata仅在本机带isCurrentSource复核闭包，IPC只发送incarnation、绑定标记和Windows transport单调bindingRevision。helper懒启动可在实际事件处补绑定；同代绑定不重置seq，新代只重置本代JS状态，不删除原native逻辑session。物理退役只turn-end隐藏，永久业务closed才remove并保留墓碑。旧源或旧incarnation迟到不能清除新代。

当前产品的deleteTask只记录任务索引deleted tombstone，保留CLI会话以便恢复；不得据此发布永久SessionEnded。原SessionEnded/session-closed仍为永久业务关闭的兼容协议合同，当前Core/Bootstrap没有该事件生产入口。本组只验证物理退役与同ID恢复，不以协议夹具冒充产品永久删除。实际会话数据purge的成功删除边界由存储维护合同管理，不借此新增永久业务关闭入口。

Computer Use原生请求同时沿既有工具上下文和MCP命名空间携带当前Runtime只读实例ID。值只能从Runtime本体注入，模型参数、Worker自报字段和顶层MCP元数据不能覆盖；REPL账本仍是请求上下文来源。该ID只关联原生动作与资源退役，不授予权限、不改变原事件ID或序号，也不替代Host当前源与绑定修订校验。旧入口缺失时保留兼容形状。

Protocol Server沿用同一关闭合同：外层shutdown flight也须失败复位，不能遮住资源owner的重试；同次并发共享、成功缓存。断开client、取消控制器与退订保持幂等，失败期间仍禁止业务准入，不能把重试当恢复服务。

进程清理不设每资源超时或吞错继续。采样停止、Server所属工作结算、共享MCP与broker、存储依赖按顺序真实完成；前置owner失败则保留后续依赖并向外传播，只有实际完成才打印shutdown completed。唯一退出预算属于最外层CLI lifecycle：正常EOF预算耗尽必须诊断未完成并非0退出；已有信号退出码保留，重复信号不重置预算。正常成功关闭不增加等待。

入口已捕获启动或连接主异常时，finally清理的次异常只记录为清理失败，保持主异常对象、分类和退出码；没有主异常时清理失败正常上抛。两类失败都不能记录关闭成功。

```mermaid
sequenceDiagram
    participant App
    participant Runtime
    participant Work as 所属工作与子会话
    participant Resources as REPL及浏览器
    participant Store as 外层存储
    App->>Runtime: close
    Runtime->>Runtime: 封闭准入并取消shutdownSignal
    Runtime->>Work: 取消并等待任务和辅助工作
    Work-->>Runtime: settled
    Runtime->>Resources: 释放所属资源
    Resources-->>Runtime: 已释放或明确失败
    Runtime-->>App: 完成或聚合错误
    App->>Store: 最后关闭
```

自然 retire 封闭新准入，允许已存在的后台工作自然完成；事件订阅必须早于再次检查，以免丢失最后一次归零通知。强制 close 取消前台、后台、子代理、内存提取和召回，等待真实的所属 Promise。重复调用共享关闭任务；失败保留引用，仅重试尚未成功释放的 owner，不把拒绝永久缓存为已关闭。

浏览器关闭失败必须向外传播，不能只记日志后报告成功。任务完成与清理成功分别结算；成功的业务执行不能因为后续清理失败改成执行失败。

脚本工作流桥接负责关闭新启动入口，Runtime 负责取消运行与子会话，子进程端口负责等待已派发的宿主请求和事件写入。关闭发生在执行前准备期间时，准备返回后必须再次检查取消，不能继续读脚本或创建运行记录。子进程退出不代表宿主请求已经完成；先等待这些请求再释放存储。取消写入 cancelled，不伪装成普通失败。

进程资源所有者还需登记尚未完成的 App 创建和存储清理 IO。进程关闭先封准入并取消当前实例，再等待这些真实操作；迟到创建的实例自行关闭且不能重新发布。资源关闭失败保留句柄并向调用方传播，后续 close 可重试，不能在 finally 无条件从所有权集合删除失败实例。存储维护不能因为 Host 关闭而提前放行下一请求或让 SQLite 提前关闭。

App 创建期间逐项登记实际取得的自有资源；借入的存储、MCP、执行端口和模型适配器不归创建者关闭。启动失败先关闭已取得的运行工作和工作流，再关闭其依赖资源，最后关闭自有存储；任何阶段失败都保留后续依赖，不发布 RuntimeRetired。清理必须等待实际完成，启动主异常始终保持原对象，次级清理异常另行记录。

协议进程仅在启动清理失败后接收可重试句柄，登记到既有资源集合，不在创建仍取得资源时提前登记。相同会话的显式重试先等待该句柄关闭成功并移除，才沿既有创建 flight 再创建；失败保留句柄且不阻塞其他会话。EOF 先等待在途创建，再扫描迟到登记的失败句柄。没有协议进程 owner 的嵌入入口只保证等待清理并报告次级失败，不承诺后台自动重试。

Desktop 连续投递和 Web 可恢复投递仍消费同一 Runtime 所有者的事件；释放不得另建 renderer 队列或改变恢复序号。

验收入口位于 `.agent-runtime/upstream-sync-3.17.2/qa/runtime/runtime-shutdown.test.ts`，覆盖在途辅助工作阻塞、自然退役后台结算、关闭取消、浏览器清理失败重试及多次关闭幂等。后续 App/子代理/工作流集成验证复用同一关闭契约。

## 工作流配额恢复

配额停止及resetAt以现有journal为唯一事实。App启动扫描与run结算共用定时唤醒；到点重新读取同一停止原因，手动恢复、替换或新的停止使旧唤醒失效。恢复复用prepareUserExecutionBoundary、既有run port及runtime追踪。重置时刻不前进不重试；瞬态拒绝有界补做，指数间隔限制错误窗口。关闭先dispose定时器再关闭run服务；不恢复闲时任务或外部统计。验收覆盖冷启动、到期复核、停止原因变化、同窗不循环、有界补做与关闭退订。
