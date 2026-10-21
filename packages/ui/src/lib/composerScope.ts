import { getRemoteWorkspaceHostIdentity } from "@tcode/shared";

const PROJECT_DRAFT_PREFIX = "__project_draft__:";
/** 项目草稿使用稳定项目 ID，主目录调整不会产生另一份同项目草稿。 */
export function resolveProjectDraftScope(projectId?: string | null): string {
  return projectId ? `${PROJECT_DRAFT_PREFIX}${projectId}` : "__draft__";
}
export function isProjectDraftScope(scopeId: string): boolean {
  return scopeId.startsWith(PROJECT_DRAFT_PREFIX) && scopeId.length > PROJECT_DRAFT_PREFIX.length;
}
/** 只为 UI 草稿隔离来源；非法的非空 identity 保持独立，不能回落为本机。 */
export function resolveComposerHostKey(workspaceIdentity?: string): string {
  const identity = workspaceIdentity?.trim();
  return identity ? (getRemoteWorkspaceHostIdentity(identity) ?? identity) : "local";
}
/** 文件请求仍携带原 cwd/identity；本函数的 key 仅用于未提交的 UI 内容。 */
export function buildComposerScopeKey(
  workspacePath: string,
  workspaceIdentity: string | undefined,
  scopeId: string,
): string {
  return isProjectDraftScope(scopeId)
    ? JSON.stringify([resolveComposerHostKey(workspaceIdentity), scopeId])
    : `${workspaceIdentity?.trim() || workspacePath}\0${scopeId}`;
}
