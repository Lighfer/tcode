import { buildRemoteWorkspaceIdentity, type RemoteTarget } from "@tcode/shared";
import type { ITCodeTaskService } from "#src/session/tcodeTaskService.js";

type RecordValue = Record<string, unknown>;
const CONTAINER_FIELDS = new Set([
  "meta",
  "taskMeta",
  "task",
  "tasks",
  "items",
  "nodes",
  "members",
  "topLevelOrders",
  "snapshot",
]);
function record(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 只投影任务合同的地址字段和已知容器，不递归扫描消息、工具输入或文件正文。
 * 当前连接 target 是外部 authority 的唯一来源，其他 authority 的记录不被重新署名。
 */
export function projectRemoteTaskResult(value: unknown, target: RemoteTarget): unknown {
  const project = (input: unknown): unknown => {
    if (Array.isArray(input)) {
      const addresses = new Map<string, string>();
      return input.flatMap((item) => {
        const result = project(item);
        if (result === undefined) return [];
        if (record(item) && record(result) && typeof result.taskId === "string") {
          const original = String(
            item.workspaceIdentity || item.workspaceKey || item.workspacePath || "",
          );
          const key = `${String(result.workspaceIdentity || result.workspaceKey || "")}\0${result.taskId}`;
          if (original && addresses.has(key) && addresses.get(key) !== original)
            throw new Error("远端任务存在重复身份，请先处理冲突记录");
          if (original) addresses.set(key, original);
        }
        return [result];
      });
    }
    if (!record(input)) return input;
    let result = input;
    if (
      typeof input.workspacePath === "string" &&
      (typeof input.taskId === "string" ||
        (typeof input.type === "string" && input.type.startsWith("workspace_")))
    ) {
      const identity = buildRemoteWorkspaceIdentity(input.workspacePath, target);
      if (input.workspaceIdentity && input.workspaceIdentity !== identity) return undefined;
      result = {
        ...input,
        workspaceIdentity: identity,
        ...(typeof input.workspaceKey === "string" ? { workspaceKey: identity } : {}),
      };
    } else if (typeof input.taskId === "string" && typeof input.workspaceKey === "string") {
      // 原分组顶层顺序只有 key，没有物理路径；远端 key 保持，裸路径键补为当前 authority。
      if (!input.workspaceKey.startsWith("remote:"))
        result = {
          ...input,
          workspaceKey: buildRemoteWorkspaceIdentity(input.workspaceKey, target),
        };
    }
    for (const key of Object.keys(result)) {
      if (!CONTAINER_FIELDS.has(key)) continue;
      const child = project(result[key]);
      if (child !== result[key]) result = { ...result, [key]: child };
    }
    return result;
  };
  return project(value);
}

/**
 * 现有远端 RPC 的只读地址适配。请求保持完整身份，由持库服务精确解析旧 key；
 * 实时 V4 帧不经过此适配，因此 ACK、分片校验、owner 与恢复水位均沿原协议执行。
 */
export function bindRemoteTaskIdentities(
  service: ITCodeTaskService,
  target: RemoteTarget,
): ITCodeTaskService {
  const methods = new Map<PropertyKey, unknown>();
  return new Proxy(service, {
    get(base, key, receiver) {
      const value = Reflect.get(base, key, receiver);
      if (typeof value !== "function" || key === "onError" || typeof key !== "string") return value;
      if (methods.has(key)) return methods.get(key);
      const method = (...args: unknown[]) => {
        const result = Reflect.apply(value, base, args);
        if (key.startsWith("onDynamic")) {
          if (typeof result !== "function") throw new Error("远端任务事件合同无效");
          return (listener: (event: unknown) => void) =>
            result((event: unknown) => {
              const projected = projectRemoteTaskResult(event, target);
              if (projected !== undefined) listener(projected);
            });
        }
        return Promise.resolve(result).then((reply) => {
          const projected = projectRemoteTaskResult(reply, target);
          if (reply !== undefined && projected === undefined)
            throw new Error("任务不属于当前远端连接");
          return projected;
        });
      };
      methods.set(key, method);
      return method;
    },
  });
}
