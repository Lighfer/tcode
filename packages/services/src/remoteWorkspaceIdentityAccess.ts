import {
  buildRemoteWorkspaceIdentity,
  getRemoteWorkspaceHostIdentity,
  type RemoteTarget,
} from "@tcode/shared";
import type { IServiceAccessor } from "./accessor.js";
import type { IProjectService } from "./project/contract.js";
import {
  bindRemoteTaskIdentities,
  projectRemoteTaskResult,
} from "./tcode-agent/remoteTaskIdentityProjection.js";

/** 控制端只接受实际连接 target 的身份，不能把另一个 Host 的完整身份发到当前连接。 */
function assertTarget(value: unknown, target: RemoteTarget): void {
  if (Array.isArray(value)) {
    value.forEach((entry) => assertTarget(entry, target));
    return;
  }
  if (!value || typeof value !== "object") return;
  const input = value as Record<string, unknown>;
  if (typeof input.workspacePath === "string" && input.workspaceIdentity) {
    // 身份串只含 authority 与路径（不含密码或密钥），可以完整写入错误消息，
    // 便于区分是 WSL 默认用户/发行版留空还是路径归一差异造成的不一致。
    const expectedIdentity = buildRemoteWorkspaceIdentity(input.workspacePath, target);
    if (input.workspaceIdentity !== expectedIdentity)
      throw new Error(
        `任务身份不属于当前远端连接: workspaceIdentity=${String(input.workspaceIdentity)}, 当前连接对应的身份=${expectedIdentity}, workspacePath=${input.workspacePath}`,
      );
  }
  // 仅检查服务参数中的任务引用，不解析用户文本、命令载荷或工具结果。
  for (const field of [
    "task",
    "workspace",
    "workspaceScopes",
    "taskRefs",
    "topLevelNodes",
    "groups",
  ])
    if (field in input) assertTarget(input[field], target);
}

/** 方法绑定只缓存函数，不缓存任务或项目事实。所有调用仍进入原 attachment 的服务。 */
function guardService<T extends object>(service: T, target: RemoteTarget): T {
  const methods = new Map<PropertyKey, unknown>();
  return new Proxy(service, {
    get(base, key, receiver) {
      const value = Reflect.get(base, key, receiver);
      if (
        typeof value !== "function" ||
        typeof key !== "string" ||
        (key.startsWith("on") && !key.startsWith("onDynamic"))
      )
        return value;
      if (!methods.has(key))
        methods.set(key, (...args: unknown[]) => {
          args.forEach((arg) => assertTarget(arg, target));
          return Reflect.apply(value, base, args);
        });
      return methods.get(key);
    },
  });
}

/**
 * 原远端连接的双向地址边界：返回值补当前 authority，入站引用保持完整身份。
 * 远端 TaskIndexRepo / ProjectRepository 在原数据库事务内解析旧主键；本层不写数据库。
 * Agent 帧、文件/终端/插件服务均复用原对象，不解包或重写实时二进制协议。
 */
export function createRemoteWorkspaceIdentityAccess(
  services: IServiceAccessor,
  target: RemoteTarget,
): IServiceAccessor {
  const base = services.projectService;
  const identity = (path: string) => buildRemoteWorkspaceIdentity(path, target);
  const project: IProjectService | undefined = base
    ? {
        onDidChange: base.onDidChange,
        migrateRetainedProjects: (roots) => base.migrateRetainedProjects(roots),
        readDirectory: (params) => base.readDirectory(params),
        readProjects: (params) => base.readProjects(params),
        async readTree(params) {
          const tree = await base.readTree(params);
          return {
            ...tree,
            hostIdentity: getRemoteWorkspaceHostIdentity(identity("/"))!,
            projects: tree.projects.map((project) => ({
              ...project,
              roots: project.roots.map((root) => ({
                ...root,
                workspaceIdentity: identity(root.rootPath),
              })),
            })),
            tasks: projectRemoteTaskResult(tree.tasks, target) as typeof tree.tasks,
            ...(tree.deletedTasks
              ? {
                  deletedTasks: projectRemoteTaskResult(
                    tree.deletedTasks,
                    target,
                  ) as typeof tree.deletedTasks,
                }
              : {}),
          };
        },
        saveProject: (input) => base.saveProject(input),
        deleteProject: (id, hostId) => base.deleteProject(id, hostId),
        async restoreProject(id, hostId) {
          const restored = await base.restoreProject(id, hostId);
          return {
            ...restored,
            roots: restored.roots.map((root) => ({
              ...root,
              workspaceIdentity: identity(root.rootPath),
            })),
          };
        },
        async projectData() {
          // 本机数据命令不能借远端代理误送到控制端或其它持库Host。
          throw new Error("project.data-local-only");
        },
        moveTask: (input) => base.moveTask(input),
        reorderProjects: (ids, hostId) => base.reorderProjects(ids, hostId),
        async prepareSession(params) {
          const result = await base.prepareSession(params);
          return { ...result, workspaceIdentity: identity(result.workspacePath) };
        },
        async resolveSessionDirectories(task, hostId) {
          const result = await base.resolveSessionDirectories(task, hostId);
          return { ...result, workspaceIdentity: identity(result.workspacePath) };
        },
      }
    : undefined;
  const overrides: Partial<IServiceAccessor> = {
    ...(project ? { projectService: guardService(project, target) } : {}),
    tcodeTaskService: guardService(
      bindRemoteTaskIdentities(services.tcodeTaskService, target),
      target,
    ),
    tcodeAgentService: guardService(services.tcodeAgentService, target),
    tcodeSessionService: guardService(services.tcodeSessionService, target),
  };
  return new Proxy(services, {
    get(baseServices, key, receiver) {
      return Object.hasOwn(overrides, key)
        ? Reflect.get(overrides, key)
        : Reflect.get(baseServices, key, receiver);
    },
  });
}
