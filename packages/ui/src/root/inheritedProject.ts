import type { ProjectSourceSnapshot } from "@/project-sidebar/index.js";

/** 只用已成功读取的本地权威快照裁决隐式继承；离线/失败/加载中不能冒充项目已删除。 */
export function resolveInheritedLocalProjectId(
  projectId: string | null | undefined,
  snapshot: Pick<ProjectSourceSnapshot, "tree" | "online" | "loading" | "error"> | undefined,
): string | null | undefined {
  if (!projectId || !snapshot || !snapshot.online || snapshot.loading || snapshot.error)
    return projectId;
  return snapshot.tree.projects.some(
    (project) => project.id === projectId && project.hostId === "local" && !project.deleted,
  )
    ? projectId
    : undefined;
}
