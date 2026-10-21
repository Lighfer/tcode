import type { IProjectService } from "./contract.js";
/** 项目改名只提交组织名称，不改变任何会话目录。 */
export async function renameExample(service: IProjectService, id: string) {
  return service.saveProject({ id, name: "项目示例" });
}
