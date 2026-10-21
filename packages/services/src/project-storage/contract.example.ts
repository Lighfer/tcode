import type { ProjectRepositoryContract } from "./contract.js";
/** 首发归属在 CLI 创建前预留，事实未出现时项目树不会伪造任务。 */
export function reserveExample(repository: ProjectRepositoryContract) {
  return repository.reserveCreatedTask({
    task: { workspacePath: "/workspace/example", taskId: "example" },
    projectId: null,
    additionalDirectories: [],
  });
}
