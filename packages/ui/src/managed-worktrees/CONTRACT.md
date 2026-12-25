# managed-worktree-ui

受管 worktree 的 renderer 组件与 hook，规格见 `docs/git/worktree.md` §3。本地项目与远程项目走同一条代码路径：创建相关界面固定从 base services 读取 worktree router，设置页按设备 Scope 读取所选设备的 inventory 服务。

- `WorktreeToggle` / `WorktreeBranchPicker`：新建任务 composer 头部的 worktree 复选框与分支选择。状态存放在 session store 的草稿字段（`draftWorktree`），每次新建草稿重置为关闭；分支选择只记录起点，不切换主目录。分支候选带 workspace identity 经 router 读所在设备。
- `useManagedWorktreeCreations` / `useManagedWorktreeSettlements`：固定从 base services 镜像 router 推送的创建记录与结束事件（本机与各在线远端设备合并），不随远程 workspace 切换服务。记录只在所在设备的 Host 内存中，是创建阶段的唯一数据源；base 未提供 worktree 能力时不订阅。结束事件按记录自带的 workspace identity 找到所属 workspace。
- `ManagedWorktreeCreatingRows`：侧栏项目下"创建 worktree 中"的行。点击时项目 tab 已打开则切过去；否则调用 `onOpenProjectDraft`（与项目"新建任务"同一路径，远程项目先连接设备），草稿就绪后再展示记录。
- `ManagedWorktreeCreationView`：发送后、会话创建前的用户消息与进度卡片，以及失败时的重试 / 不使用 worktree / 放弃。操作经 base router 按记录所属设备转发。创建成功后由 session store 的 `worktreeHandoff` 盖在会话上，直到会话时间线出现内容或订阅出错。
- `WorktreeCreatedMarker`：会话历史中的"已创建 worktree"项（CLI 写入的 timeline 标记）。
- `ForkDestinationMenu` + `ForkDestinationContext`：assistant 行分叉的两项菜单；父任务在 worktree 中时第一项为"在当前 worktree 中分叉"。`SessionPane` 提供 memo 后的 context 值。
- `useTaskWorktreePlacement`：会话的 cwd、worktree 根与可用性，只读 Host tasks-index 任务元数据（`useWorkspaceActiveTaskState.ts` 的 `useIndexedTaskMeta`，与会话头部同一数据源），不读 renderer 任务列表缓存。远程任务读所在设备 Core 的 tasks-index，可用性经 router 问所在设备。
- `getWorktreeId` / `formatWorktreeLabel`：只读任务的 worktreeRoot，从受管目录布局提取 bucket；顶部和目录组共用 ID，不读分支或附加目录猜测身份。
- `WorktreesSettingsSection`：设置 › Worktrees 分区（§3.10、§3.11），仅桌面端显示。设备来源固定为 TCode 现有事实：本机使用 base services 的 inventory；远端从 `remoteWorkspaceSessionStore.sessionsById` 按现有 `RemoteTarget` 聚合同一设备（设备键使用共享远程身份工具，不新建 Source Server 列表或 Desktop Remote Host），选择器沿用记忆设置页的设备下拉交互。活动 workspace 或 `SettingsWorktreesTarget` 带 `workspaceIdentity`/`sourceServerId` 时默认选中对应设备，目标项目只在该设备上预选项目过滤；`SettingsWorktreesTarget` 与 hookWorkspacePath 一样在首次挂载读取、挂载完成后再清理，兼容 React Strict Mode 双执行 initializer，切换设置分区或事件跳转时更新/清空；切换设备会卸载旧列表与占用空间，避免旧设备状态短暂显示。
- 列表、占用空间与删除状态只读所选设备的 `managedWorktreeInventoryService`，不缓存跨刷新事实；`useWorktreeInventory` 按列表变化事件重读并合并突发刷新，丢弃迟到读取与过期本地删除状态，占用空间逐个请求。`MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR` 显示“该设备的版本不支持”；其他读取或操作失败显示结构化文案与诊断详情，不解析 git 原文。没有 inventory 服务的设备按不支持处理，不回落本机 inventory。
- 删除权限：`creating` 条目不显示删除；`dirty && tasks.length > 0` 且 Host 未声明 `supportsConfirmedTaskRemoval` 时禁用删除；`source-missing` 且有任务时禁用删除；其余条目打开确认框，确认框展示目录/忽略文件/丢弃改动或源仓库缺失等本次实际风险，确认后只对本次展示的任务发送 `force` 与 `confirmedTaskIds`；`source-missing` 与 `removal-leftover` 始终按危险目录发送 `force` 显式确认（残留目录只允许空目录）。删除被拒绝或后台删除失败时在对应行回显结构化错误；删除中显示状态并隐藏重复删除入口。占用与权限由 Host 再次校验。
- 打开任务时远端设备的 `workspaceIdentity` 由 `buildRemoteWorkspaceIdentity(task.workspacePath, device.target)` 构造，本机任务不带 identity；打开编辑器与文件管理器按设备能力降级（SSH 用远程编辑器，WSL 可显示在文件资源管理器，Docker 仅复制路径/打开任务）。
- 对服务层的类型依赖只经 `contract.ts`。
