# managed-worktree-tasks

受管 worktree 的任务编排与设备级管理，规格见 `docs/git/worktree.md` §2.1、§3.3–§3.13、§6.1、§8。由 worktree 所在设备的 Host 运行：本地项目是本机 Window Host，远程项目是该设备的 Source Server Core，两者用同一实现。手机 attachment 不放行这两个通道。

- 两个服务由 `createManagedWorktreeServices` 一起创建，共享创建记录、删除记录与删除租约：
  - `IManagedWorktreeService`（通道 `managed-worktrees`）：新建任务、fork、重试、放弃、不使用 worktree、创建记录、起点分支、可用性与能力。
  - `IManagedWorktreeInventoryService`（通道 `managed-worktree-inventory`）：设备级列表、占用空间、删除、移除记录与列表变化事件。
- 唯一事实源：worktree 是否存在以受管根目录扫描 + `git worktree list` + 受管布局为准；"使用它的任务"按 tasks-index `worktree_root` 精确匹配；创建记录、删除记录与删除租约只在本服务内存中；占用空间每次遍历，不缓存。
- `startNewTask` / `forkToWorktree`：创建记录驱动创建视图；worktree 建好后预留任务行（workspace = 项目，cwd 与 `worktree_root` 写一次，附加目录按 §2.1 映射），再以 Host 可信身份向项目 CLI 发送带 `cwd` / `targetCwd` 的命令。fork 带入父任务 cwd 的未提交改动。所有 CLI 调用都带 workspace identity：远程 CLI 进程以 identity 为 key，只按路径寻址会找不到进程。
- `removeWorktree`（inventory）：先同步取得删除租约（`removal-gate.ts`），再检查任务（源仓库缺失与删除未完成的目录同样检查关联任务与确认列表）、终端、改动；等待租约之前已通过闸门的全部会话操作结束后，请求本 Host 上全部存活的 CLI 进程 `session/releaseUnderDirectory` 卸载 cwd 位于 worktree 内的驻留会话（会话选择与忙闲以 CLI 为准）。删除未完成只允许清理空目录；源仓库缺失必须带 `force` 显式确认。检查被拒绝时释放租约，不写删除记录。检查通过后租约放宽为只拦截 cwd 在 worktree 内的操作与 CLI 刚卸载的会话，写入"删除中"记录并返回"已开始删除"；`git worktree remove`（或源仓库不存在、删除未完成时删除受管目录）在后台按源仓库排队执行，失败写入删除记录。
- `dismissCreation` / `continueWithoutWorktree`：先按最后一次发出的命令向 CLI 查询（`commands/query`）；已执行则按"会话已启动"结束，不删除。否则撤销尚无 CLI 事实的预留行再删除残留 worktree；预留行已有 CLI 事实时同样按"会话已启动"结束。
- 删除租约由 `createWorktreeRemovalGate` 提供，`node.ts` 把同一实例交给 Agent 服务（会话命令、冷订阅）与终端服务（新建终端）。
- `createManagedWorktreeRouter`（`router.ts`）：本机 Window Host 在 base attachment 上用它代替本机服务（§6.1）。按 `workspaceIdentity` 把请求转发到 worktree 所在设备，按 `creationId` 的操作转发到记录所属设备；合并各设备的创建记录与结束事件。设备路由键必须复用共享身份工具：空 identity 是本机；SSH / WSL / Docker identity 取 `getRemoteWorkspaceHostIdentity(buildRemoteWorkspaceIdentity("/", target))` 对应的 host 身份，同一设备上的不同项目不会与另一设备上的同名路径混淆；旧 `remote:server:<id>:<path>` 按稳定设备 `remote:server:<id>` 解析。无法解析的 identity 不回落本机。设备离线时冻结它的记录、转发返回 `source-offline`，重新上线后整体替换，设备移除时删除记录。router 不保存第二份事实；在线、且握手声明了 `managedWorktrees` 能力的远端服务列表由装配方（`packages/desktop/src/host/index.ts`）从窗口远程连接注册表取得，连接上线、断开或释放时调用 `syncSources`。旧 Host 未声明能力时不进入服务列表，创建入口按不支持/离线降级。
- 删除权限与失败回显（`inventory.ts`、`removal.ts`、`removal-gate.ts`）：删除检查持有租约期间，同一 worktree 的第二次删除返回 `worktree-in-use`（detail `removing`）；创建中的 worktree 返回 detail `creating`，不写删除记录。任务占用在存在未确认任务时返回 detail `tasks`（关联任务与 CLI 刚卸载的会话都必须在本次确认列表内）；有终端返回 `terminal`，CLI 忙返回 `running`，未确认改动或源仓库缺失未显式确认返回 `worktree-dirty`。用户确认时只允许传入本次确认框展示过的 `confirmedTaskIds` 与 `force`，不能用刷新后的任务列表重试。检查通过后写入内存删除记录并由 `onDidChangeWorktrees` 通知重新读取；后台删除成功清除记录，失败写入 `status: "failed"` 的结构化错误供界面回显，不解析 git 文本。
- 文件划分：`contract.ts` 创建服务的契约（并再导出 `inventory-contract.ts` 的设备级管理契约，两者各自一个 RPC 通道）；`service.ts` 创建流程与对外接口；`inventory.ts` 设备级列表、占用空间与删除记录；`removal.ts` 删除检查与"请 CLI 卸载目录内会话"；`removal-gate.ts` 删除租约与会话操作闸门；`router.ts` 本机按设备转发与合并；`ports.ts` 注入端口。
- 所有外部副作用经 `ManagedWorktreeServicePorts`（`ports.ts`）注入，由 `node.ts` 装配。`reportActivity` 只在正在进行的 worktree 操作清单变化时上报：本机 Host 换算为阻止退出事项，Core 列入运行中任务清单（§6.4）。
