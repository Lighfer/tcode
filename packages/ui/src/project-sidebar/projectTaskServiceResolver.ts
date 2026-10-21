import type { IServiceAccessor, ITCodeTaskService } from "@tcode/services";
import { getRemoteWorkspaceHostIdentity, parseRemoteWorkspaceIdentity } from "@tcode/shared";
import type { ProjectDirectoryView } from "./contract.js";

const ROUTED_MUTATIONS = new Set([
  "setTaskPinned",
  "archiveTask",
  "unarchiveTask",
  "deleteTask",
  "deleteArchivedTask",
  "deleteArchivedTasks",
  "setTaskUnread",
]);

/**
 * 保留原全局列表及事件合同。读取沿已连接 Host，只有用户提交元数据修改时
 * 才准备对应 cwd 的逻辑 attachment，防止只看项目树就建立全部远端连接。
 */
export function createProjectTaskServiceResolver(
  directory: ProjectDirectoryView,
): (identity?: string) => IServiceAccessor | null {
  const accessors = new Map<string, IServiceAccessor>();
  return (identity) => {
    const key = identity ? getRemoteWorkspaceHostIdentity(identity) : "local";
    const snapshot = directory.snapshots.find((item) => item.source.key === key);
    if (!snapshot?.online || snapshot.error) return null;
    if (!identity) return snapshot.source.services;
    if (accessors.has(identity)) return accessors.get(identity)!;
    const parsed = parseRemoteWorkspaceIdentity(identity);
    if (!parsed) return null;
    const source = snapshot.source;
    const methods = new Map<PropertyKey, unknown>();
    const taskService = new Proxy(source.services.tcodeTaskService, {
      get(base, property, receiver) {
        const value = Reflect.get(base, property, receiver);
        if (typeof property !== "string" || !ROUTED_MUTATIONS.has(property)) return value;
        if (!methods.has(property))
          methods.set(property, async (...args: unknown[]) => {
            const input = args[0] as
              | { workspacePath?: string; workspaceIdentity?: string }
              | undefined;
            if (input?.workspaceIdentity && input.workspaceIdentity !== identity)
              throw new Error("任务修改与列表工作区身份不一致");
            const service: ITCodeTaskService = await directory.prepareTaskService(source.key, {
              workspacePath: input?.workspacePath ?? parsed.workspacePath,
              workspaceIdentity: identity,
            });
            return Reflect.apply(Reflect.get(service, property), service, args);
          });
        return methods.get(property);
      },
    });
    const accessor = new Proxy(source.services, {
      get(base, property, receiver) {
        return property === "tcodeTaskService"
          ? taskService
          : Reflect.get(base, property, receiver);
      },
    });
    accessors.set(identity, accessor);
    return accessor;
  };
}
