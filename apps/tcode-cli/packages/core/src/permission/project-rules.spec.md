# 草稿与持久会话的项目权限规则

项目规则只由现有 SessionStore 的项目 local-setting 读写。MCP App 在草稿首发前也可调用工具；用户选择“始终允许本项目”时，必须先保存原项目规则，保存失败则不得执行该次工具。不得为了授权创建持久会话行，也不维护第二份待保存授权或内存项目规则。

权限执行器先读取当前 session 行。通过归属校验和身份升级后的行，其 `projectID` 或会话专属 permission 始终优先。仅当 Runtime 确认自身尚未持久化时，可经只读回调取得既有 `Runtime.getProjectId()`；该身份来自固定 workspaceRoot，不随 Bash cwd、工具参数或模型输入改变。已持久化却缺行的 Runtime 不得借用这个草稿入口。无此可选回调的旧执行器调用方保留原合同。

## 完整项目身份

旧项目 ID 使用 ASCII 清洗和 80 字符截断，不同长路径、中文名称或标点路径可能共享权限。新 ID 由 core 唯一 helper 使用完整身份键的 SHA-256 生成，并带版本前缀。身份键使用下述单一解析器的有效绑定身份，缺省才使用完整规范化 workspacePath；Windows 本地路径大小写不敏感，POSIX 路径保留大小写。bootstrap 只委托该 helper，不再复制算法。create、Runtime、首条活动、fork、历史导入及远程维护都使用同一规则；工具 cwd 不参与项目身份。

旧会话先经过现有 workspace/identity 准入，再由原 SessionStore 按 session ID、旧项目 ID、directory、path、workspace_id 做条件更新。项目 ID 和该 session_id 精确关联的输入历史在同一同步事务中迁移；失败回滚，成功重复调用幂等，并发冲突只能在重新读取且证明同一目标后接受。没有 session_id 的旧输入历史不自动归属。不得全表改 ID，也不得修改旧 migration SQL 或校验和。

旧 project ruleset/default mode 只有有损 ID，没有完整授权来源，不自动复制到新 ID。旧记录保留，新项目身份需要重新批准。明确会话专属 permission 不跨会话迁移。未知或冲突归属返回可识别错误，不套用旧 allow/yolo。默认模式只读取新身份；没有新项目偏好时沿原已显式配置/会话选择合同处理，缺省仍为 build，不把旧碰撞项目偏好补作默认。

迁移事务在原 session_entry 保存单条不可变来源事实及旧执行快照边界。旧初始 permission.mode/EXECUTION_STATE 无独立命令来源时，恢复有效 mode 收紧为 build；保留 Plan 和 guarded 等更严限制，不因移除歧义项目 deny 又继承宽松默认模式。原 legacy payload 不改。Host 最后 assistant.mode 和恢复请求 hint 不属于本次用户重新授权；CLI 本次明确模式参数仍按原 invocation override 合同生效。

用户经原模式命令重新选择后，原 SessionModeChanged 事件及绑定项目 ID 随同一个 EXECUTION_STATE 快照原子持久化为来源 receipt。实际保存成功后才改变内存并发布同一事件；失败不执行未知权限。恢复只接受同会话、新项目身份、当前 mode 和迁移边界一致的 command 来源。tool/system、自动初始化/fork、外部导入数据不能制造此证明；普通 Plan 工具只能保留已有证明，不能创建授权。完全访问沿其原事务 receipt 路径，新增身份绑定，旧缺席值不解除迁移约束。草稿不为 receipt 提前落行或新增待保存队列。

恢复后的完全访问投影使用同一身份、来源和当前有效mode约束。迁移前、无项目绑定、其它会话或已被更严模式替代的旧receipt只保留历史，不能恢复lastPermissionGrantId并驱动Composer重新授权。

普通Submission中的mode/Plan是配置标签，不代表新用户授权。它只能在当前已验证有效权限上收紧，Plan不得由无来源标签解除，也不能生成command receipt。第一方UI仅在实际权限/Plan点击时冻结配对的permissionModeSelection；它必须与本次mode/Plan完全匹配才走原command授权路径。原草稿/CommandInbox分别继续拥有未提交与已受理意图，不增加权限队列。历史编辑/重试重建不复制该用户选择事实；live已受理队列保留其原真实选择，冷恢复清扫旧pending的合同不变。

固定模型的execution-scoped Guide与普通Guide共享同一权限来源判断，仅保持原执行模型锁。未带配对选择的Guide不得扩大权限、退出Plan或写command receipt。投影中的permissionGrant只代表当前有效完全访问：收紧mode事件清除旧标记，完整权限种子同步读取Runtime当前授权，缺席标记时也清除；纯模型/工作模式部分种子不改授权。模式字段仍保留原事件优先合同，不能因此继承过期的授权标记。

这是可见的兼容收紧：旧客户端仅随普通输入或创建配置携带mode时不能扩大权限或解除Plan，需使用原显式模式命令；本次CLI明确flag保持原合同。旧本机草稿及Recent中的宽松历史模式需重新选择，正文、附件、模型与更严约束保留。Desktop continuous与Web replayable均在同一CommandInbox准入后保留本次显式选择；完成历史不保存可重放的选择标签，编辑/重试不得据历史制造command来源。

所有fork入口与注册子任务使用父Runtime已验证的有效权限。历史assistant只可追加Plan或guarded等收紧约束，不能以旧yolo/edit生成新子任务的宽松初始状态；模型/正文/目标边界继续按原fork合同恢复。

有效绑定身份由core单一解析器决定：顶层workspaceIdentity.trim优先，缺省兼容既有memory.workspaceIdentity.trim，再回退路径。旧memory-only调用方的不透明隔离键仍用于projectID、持久workspaceID和恢复校验，不强制增加顶层字段。两者同时不同，授权取顶层，显式memory保留自身记忆根；resume不无条件覆盖。未显式memory时可继承实际绑定身份。共享协议装配显式传顶层身份，原memory-only记录按可证完整归属正常升级；未发布错误v2数据不做无边界猜测迁移。

会话列表沿原 directory 和 workspace identity 事实读取旧数据，不仅查询新 projectID，也不能用 OR 旧碰撞 ID 的方式扩大范围。只有已证明属于目标 workspace 的记录可展示或恢复；同路径不同 identity 不混入。原 Desktop continuous 与 Web replayable 均由同一后端事实投影。

读取和保存必须共用同一个项目解析路径。数据库错误向既有 StorageError 出口传播；具备 Runtime 回调却没有有效项目所有者时，持久授权明确失败，不把跳过保存当成功。普通单次授权、会话专属规则、计划模式和模型代审的权限决定保持原合同。

```mermaid
sequenceDiagram
  participant App as MCP App
  participant Executor as 原权限执行器
  participant Runtime as 当前Runtime
  participant Store as 原项目规则存储
  App->>Executor: 调用工具
  Executor->>Store: 读取session及项目规则
  opt 尚无session行
    Executor->>Runtime: 取得真实未持久化实例的项目身份
    Runtime-->>Executor: 固定workspaceRoot的原projectId或缺席
  end
  Executor->>App: 请求批准
  App->>Executor: 始终允许本项目
  Executor->>Store: 保存同一项目规则
  Store-->>Executor: 实际成功或失败
  Executor-->>App: 成功后执行；失败返回原错误
```

验收使用真实 App、Runtime 和隔离 SQLite，MCP 工具执行与批准应答使用受控端口：草稿不落会话行而可保存/重读规则；关闭重建后同项目仍生效；其它项目及不同工具输入不继承；持久行身份和会话规则优先；已持久化缺行不得 fallback；保存错误不得执行工具；改变工具 cwd 不改变授权项目。补齐 80 字符后分叉、中文/标点、Windows 大小写等价、POSIX 大小写不同、同 cwd 不同 identity、旧规则/default mode 不继承、会话专属规则保留、事务回滚/并发 CAS/幂等、输入历史精确迁移与旧列表归属过滤。

旧初始 yolo、Plan、旧 deny 配宽松默认、Host mode hint、伪造 tool/system proof 均须覆盖；至少经过两次关闭重建，证明重确认前保持安全、真实命令重确认后可恢复。状态与 receipt 写入失败不得单边成功，CAS 失败不得提前保存迁移来源；外部导入/分享/restore 不复制命令证明。
