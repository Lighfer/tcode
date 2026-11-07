# Plan 权限、子代理与脚本执行边界

## 权限所有者

`PermissionService` 是权限规则的唯一判定者。Plan 是基础模式上的收紧条件，不能因为进入 Plan 而免掉基础模式本来需要的审批。只读且免审批的工具可直接放行；需要审批的只读工具继续基础模式判定。非只读、非破坏性 MCP 在 build/edit 的 Plan 中必须单次询问，不提供持久允许或完全访问；yolo/guarded 的 MCP 继续原模式合同。普通写工具及破坏性操作不能通过 Plan。

计划流程里的用户交互工具（`requiresUserInteraction` 为真、非破坏性，且副作用范围是 `session` 或 `userInteraction`；当前是 `ExitPlanMode` 与 `AskUserQuestion`）本身就是用户审批入口，不属于被 Plan 硬禁止的写入类工具。Plan 对它们不返回决定，继续由 `tool.userInteraction` 单次询问把结果交给用户，询问选项保持 `no-always-allow`；用户拒绝或取消时会话仍留在 Plan。副作用范围为 workspace 等其他值、或声明为破坏性的交互工具仍按 Plan 硬禁止处理，不能借 `requiresUserInteraction` 绕过。`ExitPlanMode` 在 Plan 未启用时仍由 `mode.plan.exitOnly` 拒绝。

Guarded 的危险命令规则始终保持单次人工确认。项目 deny 继续生效，项目 ask 与工具 alwaysAsk 不能覆盖 Plan 的硬禁止；输入改写后按同一上限重判。`optionsPolicy` 从权限决定覆盖工具声明，并沿原 broker、事件、投影和恢复路径传播，不新增审批所有者。

“帮我批准”的模型代审继续使用本回合冻结模型和不可变输入；Plan、单次确认、项目或 Hook 强制询问均不得进入代审。取消、模式或工作目录变更使代审结果失效。

## 子代理

Explore 与普通子代理使用父权限服务，继承父当前执行状态。插件 profile 的权限声明只能收紧父权限。冷恢复 child 可以恢复历史，但本次执行权限以父传入的执行状态为准。工作流 actor 保持创建时 journal 权限快照，不能把 UI 当前模式写回运行中的 run。

## Bash 只读分类

sed 只对已完整识别的安全打印与替换语法免审批。脚本执行、替换执行、写入、外部脚本和后置选项不能被当作普通文件参数。分类使用既有 Bash AST 的 argv，不再次解析 shell 字符串。

## 验收

- build/edit/guarded/yolo 各自与 Plan 的组合遵守上述规则；审批选项、模型代审和取消不能放宽 Plan。
- Plan 中 `ExitPlanMode` 进入用户确认（`tool.userInteraction`，选项 `no-always-allow`），不得返回 `mode.plan.nonReadOnly`；`AskUserQuestion` 同样进入确认；workspace 副作用或破坏性的交互工具仍被拒绝。回归测试在 `plan-mode-policy.test.ts`。
- Explore、插件 profile、用户自定义 profile 和恢复 child 保留父 deny/allow 与本次降权。
- sed 的 `e`、`s///e`、后置 `-e/-f/-i` 不免审批；正常 `sed -n 1,3p file` 与 stdin 替换保持可用。
- Desktop 连续投影与 Web 可重放恢复使用同一权限事实，不改变 owner/lease 或 CommandInbox 准入。
- 新测试放在 `.agent-runtime/upstream-sync-3.17.2/qa/runtime`，不得用真实危险操作证明拒绝有效。

# 父会话 Plan 与自定义子代理

父会话已接受的 Plan 状态是本次子代理执行的不可放宽上限。插件和用户 profile 的 bypassPermissions、dontAsk、acceptEdits、auto 都不能解除；非 Plan 父会话继续遵守用户显式 profile 的官方语义。新建子会话使用创建时父状态快照，冷恢复按本次父状态重新约束，子代理调用 ExitPlanMode 也不能自行解除父级限制。有效 planEnabled 必须为 true，不能因 auto 尚未实现而偶然没有执行。

Plan 的硬禁止判定优先于项目 ask、alwaysAsk 和 Memory Markdown 特例，人工批准普通审批不能解除禁止写入或破坏性操作。合法 Enter/ExitPlan 会话控制保持原入口。非 Plan 的原审批语义、只读项目 ask、可信 Hook 对可询问的非破坏 MCP 的 allow 语义保留；Hook 改写输入后仍按同一 Plan 上限重新判定。硬禁止不能在 Memory 专用路径被改成 allow。
