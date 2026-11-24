import type { DatabaseSync } from "node:sqlite";
import type { ProjectTaskRef } from "#src/project-storage/repository-contract.js";
export * from "#src/project-storage/repository-contract.js";

/** 连接生命周期仍由现有任务索引拥有；仅供 Host 启动装配注入。 */
export interface ProjectDatabasePort {
  ensureReady(): Promise<void>;
  getProjectStorageConnection(): DatabaseSync;
  configureProjectStorage?(hooks: {
    prepare(db: DatabaseSync): Promise<void>;
    admitTask(db: DatabaseSync, task: ProjectTaskRef): void;
  }): void;
}
