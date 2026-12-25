# project-storage

持久化规则见 `../project/project.spec.md`。只写项目组织态，既有任务事实和组织状态仍由 `TaskIndexRepo` 的公开适配端口维护。所有数据库访问位于 adapters 层，事务中不跨 await。模块不读取文件目录、创建 Agent 或自行推断远端归属。

- **兼容增量迁移**：保留既有 `0004`–`0007` 迁移 ID 与 checksum 不变（不引入未获准的 `cli_*` / `host_id` 影子列）。通过加法迁移 `0008_worktree_and_creation_receipts` 在 `tasks` 与 `project_task_admissions` 上增加可空 `root_path`、`worktree_root`、建表 `session_creation_commands(workspace_key, client_id, command_id, session_id)` 及部分索引 `idx_tasks_worktree_root`。`session/tasksDatabase/migrations.ts` 保留 `0001`–`0004` 不变并追加 `0005_task_permanent_deletion`（`task_purge` 表及 `task_purge_restore_guard` / `task_purge_insert_guard` 触发器）。
- **创建回执与 Worktree 端口**：
  - `findCreationReceipts({ creationCommand })` 只读按 `(client_id, command_id)` 查询回执及当前任务目录，不带 `workspace_key`；无回执返回空数组，回执对应任务已缺失时报 `project.creation-task-missing`。
  - `reserveCreatedTask` 扩展支持可选 `creationCommand`、`cwd`、`worktreeRoot`、`forkedFromTaskId`（fork 在同一写事务内继承父任务的 `cwd` / `worktreeRoot` / `additionalDirectories`）。
  - `readTaskCwd(task)` 返回任务行的 `root_path ?? workspace_path`，无行返回 `null`。
  - `releaseReservedTask({ task })` 撤销尚无 CLI 事实（未入真实 `tasks` 行或仍处于未实例化预留态）的预留与创建回执，返回 `"released" | "absent" | "kept"`。
  - `listTasksByWorktree({ worktreeRoot })` 按 `worktree_root` 精确查询未删除任务与预留行。
  - worktree 任务放置校验只要求存在项目归属、cwd 位于 worktree 根内；本地与远端 `workspaceIdentity` 使用同一规则，不因远程身份拒绝，路径仍为该设备文件系统内的绝对路径。
- **永久删除门禁**：`task_purge` 仅存 `(workspace_key, task_id, state)`，不存标题或正文；`dataRepository` 按 `root_path ?? workspace_path` 提供清理用 `cwd` 且保留真实 `workspacePath`。
