import { join } from "node:path";
import { createProjectService } from "../../src/project/index.js";
import { createProjectStorage } from "../../src/project-storage/index.js";
import { TaskIndexRepo } from "../../src/session/taskIndexRepo.js";

/**
 * 一个窗口的 Host 在任务索引库上的真实项目服务栈。
 * 不同的栈（包括不同进程里的栈）指向同一个数据库文件，用来模拟多个窗口。
 */
export function createProjectStack(root: string) {
  const repo = new TaskIndexRepo(join(root, "tasks-index.sqlite"));
  const storage = createProjectStorage({
    database: repo,
    settings: async () => ({ lastWorkspaceSession: [] }),
    backupDirectory: join(root, "backup"),
  });
  const service = createProjectService({
    repository: storage.repository,
    workspaceDirectory: join(root, "workspace"),
  });

  return { service, storage, taskIndex: repo, close: () => repo.close() };
}

export type ProjectStack = ReturnType<typeof createProjectStack>;

/** 与 Root 的目录入口一致：单目录、按目录查找或新建。 */
export function openDirectory(stack: ProjectStack, path: string) {
  return stack.service.saveProject({ roots: [path], reuseExistingRoot: true });
}
