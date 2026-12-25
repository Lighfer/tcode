import { isRemoteWorkspaceIdentity } from "@tcode/shared";
import { getContainingDirectoryPath, getPathLeaf } from "@/lib/path.js";
import type { WorkspacePathOpenRequest } from "@/lib/workspacePathNavigation.js";

export interface NewTabLauncherScope {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string | null;
}

/**
 * 新标签页搜索命中的文件始终属于当前工作区，远程会话必须携带原身份与 remoteSessionId，
 * 不能退回本机基础文件服务按同名路径读取。
 */
export function buildNewTabFileOpenTarget(
  path: string,
  scope: NewTabLauncherScope,
): WorkspacePathOpenRequest {
  return {
    path,
    label: getPathLeaf(path),
    workspacePath: scope.workspacePath,
    workspaceIdentity: scope.workspaceIdentity,
    workspaceRemoteSessionId: scope.remoteSessionId ?? undefined,
  };
}

/**
 * 内置浏览器捕获的本地 file: 路径：远程工作区沿用远程身份；本机文件交给基础本机服务，
 * 以所在目录为作用域，不把任意本地绝对路径冒充当前工作区内的文件。
 */
export function buildBrowserLocalFileOpenTarget(
  path: string,
  scope: NewTabLauncherScope,
): WorkspacePathOpenRequest {
  const remote =
    Boolean(scope.remoteSessionId) || isRemoteWorkspaceIdentity(scope.workspaceIdentity ?? "");
  if (remote) {
    return {
      path,
      label: getPathLeaf(path),
      workspacePath: scope.workspacePath,
      workspaceIdentity: scope.workspaceIdentity,
      workspaceRemoteSessionId: scope.remoteSessionId ?? undefined,
    };
  }
  return {
    path,
    label: getPathLeaf(path),
    workspacePath: getContainingDirectoryPath(path) ?? undefined,
    serviceScope: "base-local",
  };
}
