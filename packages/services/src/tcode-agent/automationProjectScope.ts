/** Host 创建定时定义时确认的范围；模型工具只提供绑定任务，不能指定另一项目。 */
export interface AutomationProjectScope {
  workspacePath: string;
  workspaceIdentity?: string;
  projectId?: string | null;
  targetTaskId?: string;
}

/** 组织事实由装配层项目服务解析；旧载体不支持项目时只允许保持未归类。 */
export async function resolveAutomationProjectId(
  input: AutomationProjectScope,
  resolve?: (input: AutomationProjectScope) => Promise<string | null>,
): Promise<string | null> {
  if (
    input.projectId !== undefined &&
    input.projectId !== null &&
    (typeof input.projectId !== "string" ||
      !input.projectId.trim() ||
      input.projectId.trim() !== input.projectId)
  ) {
    throw new Error("定时任务项目 ID 无效");
  }
  if (resolve) return resolve(input);
  if (input.projectId) throw new Error("当前 Host 不支持项目定时任务");
  return null;
}
