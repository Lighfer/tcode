import type { AppSettings } from "@tcode/shared";
import { sqliteMigrations } from "@tcode/shared/sqlite-migrations";
import { ProjectRepository } from "./repository.js";
import type { ProjectDatabasePort, ProjectRepositoryContract } from "./contract.js";
export type * from "./contract.js";
export type { ProjectDataRepositoryContract } from "./data-contract.js";
import { createProjectDataRepository } from "./dataRepository.js";

// 加法迁移的冻结输入：不修改原 tasks 版本 SQL、checksum、归档或未读列。
const PROJECT_SQL = `
CREATE TABLE IF NOT EXISTS projects(project_id TEXT PRIMARY KEY,host_id TEXT NOT NULL,name TEXT NOT NULL,name_overridden INTEGER NOT NULL DEFAULT 0,position INTEGER NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS project_roots(project_id TEXT NOT NULL REFERENCES projects(project_id),root_path TEXT NOT NULL,position INTEGER NOT NULL,is_primary INTEGER NOT NULL,PRIMARY KEY(project_id,root_path));
CREATE TABLE IF NOT EXISTS project_task_admissions(workspace_key TEXT NOT NULL,workspace_path TEXT NOT NULL,task_id TEXT NOT NULL,project_id TEXT REFERENCES projects(project_id),execution_directories TEXT,PRIMARY KEY(workspace_key,task_id));
-- tasks additions: project_id TEXT, project_ownership_decided INTEGER NOT NULL DEFAULT 0, execution_directories TEXT
-- preserved settings seeds, unique root ownership v1
`;
const WORKTREE_AND_RECEIPTS_SQL = `
CREATE TABLE IF NOT EXISTS session_creation_commands (
  workspace_key TEXT NOT NULL,
  client_id TEXT NOT NULL,
  command_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  PRIMARY KEY (workspace_key, client_id, command_id)
);`;
// 事实版本由数据库在同一写事务中推进，多个窗口/进程读取同一库也有一致顺序，不依赖系统时钟。
const PROJECTION_VERSION_SQL = `
INSERT OR IGNORE INTO project_migration_state(key,value) VALUES('projection_version','0');
${["tasks", "projects", "project_roots"]
  .flatMap((table) =>
    ["INSERT", "UPDATE", "DELETE"].map(
      (event) =>
        `CREATE TRIGGER IF NOT EXISTS project_projection_${table}_${event.toLowerCase()} AFTER ${event} ON ${table} BEGIN UPDATE project_migration_state SET value=CAST(value AS INTEGER)+1 WHERE key='projection_version'; END;`,
    ),
  )
  .join("\n")}
`;
/** 旧索引先准备，新组织迁移串行执行；连接和任务事实始终由注入端口拥有。 */
export function createProjectStorage(options: {
  database: ProjectDatabasePort;
  settings: () => Promise<Pick<AppSettings, "lastWorkspaceSession">>;
  backupDirectory: string;
  remoteSingleRoot?: boolean;
  warn?: (message: string) => void;
}) {
  let currentRepository: ProjectRepository | undefined;
  let ready: Promise<ProjectRepository> | undefined;
  let currentDb: ReturnType<ProjectDatabasePort["getProjectStorageConnection"]> | undefined;
  const prepare = async (
    db: ReturnType<ProjectDatabasePort["getProjectStorageConnection"]>,
  ): Promise<ProjectRepository> => {
    if (db !== currentDb) {
      currentDb = db;
      ready = undefined;
      currentRepository = undefined;
    }
    if (!ready)
      ready = (async () => {
        const settings = await options.settings();
        const projectRepo = new ProjectRepository(db, options.remoteSingleRoot);
        await sqliteMigrations.migrate(
          db,
          [
            {
              id: "0004_logical_projects",
              appVersion: "0.0.13",
              sql: PROJECT_SQL,
              touchedTables: ["tasks", "projects", "project_roots", "project_task_admissions"],
              apply(database) {
                database.exec(PROJECT_SQL);
                const columns = database.prepare("PRAGMA table_info(tasks)").all();
                for (const [name, definition] of [
                  ["project_id", "TEXT"],
                  ["project_ownership_decided", "INTEGER NOT NULL DEFAULT 0"],
                  ["execution_directories", "TEXT"],
                ])
                  if (!columns.some((column) => column.name === name))
                    database.exec(`ALTER TABLE tasks ADD COLUMN ${name} ${definition}`);
                // 首次顺序只来自保留的本机项目；历史目录、最近访问和对话均不生成容器。
                const paths = [
                  ...new Set(
                    (settings.lastWorkspaceSession ?? [])
                      .filter(
                        (entry) =>
                          entry.kind === "local" && entry.workspacePurpose !== "conversation",
                      )
                      .map((entry) => entry.workspacePath),
                  ),
                ];
                for (const path of [...paths].reverse())
                  projectRepo.saveProject({ roots: [path], primaryRoot: path });
                projectRepo.reconcilePendingTasks();
              },
            },
            {
              id: "0005_retained_remote_projects",
              appVersion: "0.0.13",
              sql: "CREATE TABLE IF NOT EXISTS project_migration_state(key TEXT PRIMARY KEY,value TEXT NOT NULL);",
              touchedTables: ["project_migration_state"],
            },
            {
              id: "0006_frozen_task_directories",
              appVersion: "0.0.13",
              // 未记录快照的历史任务来自单目录版本；不能用今天的项目目录扩大旧任务的权限范围。
              sql: "UPDATE tasks SET execution_directories='[]' WHERE execution_directories IS NULL; UPDATE project_task_admissions SET execution_directories='[]' WHERE execution_directories IS NULL;",
              touchedTables: ["tasks", "project_task_admissions"],
            },
            {
              id: "0007_project_projection_version",
              appVersion: "0.0.13",
              sql: PROJECTION_VERSION_SQL,
              touchedTables: ["project_migration_state", "tasks", "projects", "project_roots"],
            },
            {
              id: "0008_worktree_and_creation_receipts",
              appVersion: "3.18.2",
              sql: WORKTREE_AND_RECEIPTS_SQL,
              touchedTables: ["tasks", "project_task_admissions", "session_creation_commands"],
              apply(database) {
                database.exec(WORKTREE_AND_RECEIPTS_SQL);
                const taskColumns = database.prepare("PRAGMA table_info(tasks)").all();
                for (const [name, definition] of [
                  ["root_path", "TEXT"],
                  ["worktree_root", "TEXT"],
                ]) {
                  if (!taskColumns.some((column) => column.name === name)) {
                    database.exec(`ALTER TABLE tasks ADD COLUMN ${name} ${definition}`);
                  }
                }
                database.exec(
                  "UPDATE tasks SET root_path = workspace_path WHERE root_path IS NULL; CREATE INDEX IF NOT EXISTS idx_tasks_worktree_root ON tasks(worktree_root) WHERE worktree_root IS NOT NULL;",
                );
                const admissionColumns = database
                  .prepare("PRAGMA table_info(project_task_admissions)")
                  .all();
                for (const [name, definition] of [
                  ["workspace_identity", "TEXT"],
                  ["cwd", "TEXT"],
                  ["worktree_root", "TEXT"],
                  ["forked_from_task_id", "TEXT"],
                ]) {
                  if (!admissionColumns.some((column) => column.name === name)) {
                    database.exec(
                      `ALTER TABLE project_task_admissions ADD COLUMN ${name} ${definition}`,
                    );
                  }
                }
              },
            },
          ],
          {
            database: "tasks_index",
            journalTable: "tasks_schema_migration",
            backupDirectories: [options.backupDirectory],
            onBackupSkipped: () => options.warn?.("项目迁移备份因可用空间不足被跳过"),
          },
        );
        // 旧客户端写入的新行使用默认未判定位，新版首次读取前只补一次归属。
        projectRepo.reconcilePendingTasks();
        return projectRepo;
      })().catch((error) => {
        ready = undefined;
        throw error;
      });
    currentRepository = await ready;
    return currentRepository;
  };
  // 原任务入口的 ensureReady 等待此准备完成，禁止异步备份期间向同一事务混入业务写入。
  options.database.configureProjectStorage?.({
    prepare: async (db) => {
      await prepare(db);
    },
    admitTask(db, task) {
      if (db !== currentDb || !currentRepository) throw new Error("项目存储尚未准备完成");
      currentRepository.reconcileTask(task);
    },
  });
  const repository = async (): Promise<ProjectRepositoryContract> => {
    await options.database.ensureReady();
    return prepare(options.database.getProjectStorageConnection());
  };
  return {
    repository,
    dataRepository: async () => {
      await repository();
      return createProjectDataRepository(
        options.database.getProjectStorageConnection(),
        options.remoteSingleRoot,
      );
    },
  };
}
