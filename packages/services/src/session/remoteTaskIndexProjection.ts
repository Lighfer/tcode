import type { TaskIndexRepo } from "./taskIndexRepo.js";

type RecordValue = Record<string, unknown>;
const INPUT_FIELDS = ["meta", "task", "workspaceScopes", "taskRefs", "groups", "topLevelNodes"];
const OUTPUT_FIELDS = new Set([
  "meta",
  "task",
  "tasks",
  "items",
  "nodes",
  "members",
  "topLevelOrders",
]);
function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 请求自身给出外部作用域；这里只保留本次调用的投影参数，不登记另一份身份索引。 */
function requestedIdentities(
  value: unknown,
  scopes = new Map<string, string>(),
): Map<string, string> {
  if (Array.isArray(value)) value.forEach((entry) => requestedIdentities(entry, scopes));
  else if (isRecord(value)) {
    if (typeof value.workspacePath === "string" && typeof value.workspaceIdentity === "string") {
      const previous = scopes.get(value.workspacePath);
      if (previous && previous !== value.workspaceIdentity)
        throw new Error("同一远端路径不能使用两个请求身份");
      scopes.set(value.workspacePath, value.workspaceIdentity);
    }
    for (const key of INPUT_FIELDS) if (key in value) requestedIdentities(value[key], scopes);
  }
  return scopes;
}

/** 底层仓库继续使用原主键；返回调用者时恢复请求的完整身份，避免旧 meta 改写运行态路由。 */
function projectReply(value: unknown, scopes: Map<string, string>): unknown {
  if (Array.isArray(value)) {
    const origins = new Map<string, string>();
    return value.map((item) => {
      const result = projectReply(item, scopes);
      if (isRecord(item) && isRecord(result) && typeof result.taskId === "string") {
        const nativeKey = String(
          item.workspaceIdentity || item.workspaceKey || item.workspacePath || "",
        );
        const key = JSON.stringify([
          result.workspaceIdentity || result.workspaceKey || result.workspacePath,
          result.taskId,
        ]);
        if (nativeKey && origins.has(key) && origins.get(key) !== nativeKey)
          throw new Error("远端任务存在重复身份，请先处理冲突记录");
        if (nativeKey) origins.set(key, nativeKey);
      }
      return result;
    });
  }
  if (!isRecord(value)) return value;
  let result = value;
  if (typeof value.taskId === "string") {
    const path = typeof value.workspacePath === "string" ? value.workspacePath : value.workspaceKey;
    const identity = typeof path === "string" ? scopes.get(path) : undefined;
    if (identity && !value.workspaceIdentity)
      result = {
        ...value,
        ...(typeof value.workspacePath === "string" ? { workspaceIdentity: identity } : {}),
        ...(typeof value.workspaceKey === "string" ? { workspaceKey: identity } : {}),
      };
  }
  for (const key of Object.keys(result))
    if (OUTPUT_FIELDS.has(key)) {
      const child = projectReply(result[key], scopes);
      if (child !== result[key]) result = { ...result, [key]: child };
    }
  return result;
}

/**
 * 远端持库服务的返回值适配；底层方法绑定原实例，内部 SQL 和项目事务仍只有一个所有者。
 * 仅为带完整作用域的请求补回身份，全库读取保持原生记录，供控制端按真实 target 投影。
 */
export function projectRemoteTaskIndex(repo: TaskIndexRepo): TaskIndexRepo {
  const methods = new Map<PropertyKey, unknown>();
  return new Proxy(repo, {
    get(base, key, receiver) {
      const value = Reflect.get(base, key, receiver);
      if (typeof value !== "function" || key === "onDidChange") return value;
      if (!methods.has(key))
        methods.set(key, (...args: unknown[]) => {
          const scopes = requestedIdentities(args);
          const result = Reflect.apply(value, base, args);
          return scopes.size
            ? Promise.resolve(result).then((reply) => projectReply(reply, scopes))
            : result;
        });
      return methods.get(key);
    },
  });
}
