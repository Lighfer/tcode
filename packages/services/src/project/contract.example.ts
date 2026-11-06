import type { IProjectService } from "./contract.js";
/** 项目改名只提交组织名称，不改变任何会话目录。 */
export async function renameExample(service: IProjectService, id: string) {
  return service.saveProject({ id, name: "项目示例" });
}

/** 恢复保留项目目录和排序，不为缺失目录创建替代文件夹。 */
export async function restoreExample(service: IProjectService, id: string) {
  return service.restoreProject(id);
}

/** 本机已软删项目可显式清理，结果仍保留未能删除的会话计数。 */
export async function deleteDataExample(service: IProjectService, id: string) {
  return service.projectData({ operation: "purge", projectId: id });
}
