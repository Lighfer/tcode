import { createHash } from "node:crypto";
import type {
  McpPort,
  McpServerConfig,
  McpServerStatus,
  WorkspaceMcpAdmissionUpdatedPayload,
} from "@tcode/contracts";
import type { WorkspaceMcpTrustContract } from "./contract.js";
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** 准入包住 lease 而非 UI；subagent、旧连接和资源读取也必须经过同一权限边界。 */
export function guardPort(
  port: McpPort,
  authority: WorkspaceMcpTrustContract,
  target: {
    workingDirectory: string;
    workspaceIdentity: string;
  },
  signal?: AbortSignal,
  onAdmissionChanged?: (state: WorkspaceMcpAdmissionUpdatedPayload) => Promise<void>,
): McpPort {
  const configurations = new Map<string, McpServerConfig>();
  const blocked = new Map<string, McpServerStatus>();
  let mutationTail: Promise<unknown> = Promise.resolve();
  let closed = false;
  const isClosed = () => closed || signal?.aborted === true;
  let admissionTail = Promise.resolve();
  let publishedAdmission: string | undefined;
  const refreshWorkspaceTrustAdmission = (reannounce = false): Promise<void> => {
    if (!onAdmissionChanged || isClosed()) return Promise.resolve();
    // 重读与发布共用一个顺序，避免设置授权后的清零被较早的 pending 读取覆盖。
    const next = admissionTail.then(async () => {
      if (isClosed()) return;
      const pending = Object.entries(await authority.inspect())
        .filter(([, review]) => review.configuredEnabled && !review.trusted)
        .map(([name, review]) => [name, review.declarationDigest] as const)
        .sort(([left], [right]) => left.localeCompare(right));
      if (!reannounce && publishedAdmission === undefined && pending.length === 0) return;
      const state = {
        pendingCount: pending.length,
        bundleDigest: hash(pending),
        workspaceIdentity: target.workspaceIdentity,
      };
      const serialized = JSON.stringify(state);
      if (isClosed() || (!reannounce && publishedAdmission === serialized)) return;
      await onAdmissionChanged(state);
      publishedAdmission = serialized;
    });
    admissionTail = next.catch(() => undefined);
    return next;
  };
  // 进行中变更的准入判定段（读信任记录、写 configurations/blocked）；请求只等这一段。
  let deciding: Promise<void> = Promise.resolve();
  // 连接替换只有一个 owner；配置 A 的迟到握手不能覆盖配置 B 的执行映射。
  // 每个变更先同步登记自己的判定段，判定完成即调用 decided，再等连接握手。
  const mutate = <T>(operation: (decided: () => void) => Promise<T>): Promise<T> => {
    const result = mutationTail.then(async () => {
      if (isClosed()) throw new Error("MCP port is closed");
      const decision = Promise.withResolvers<void>();
      deciding = decision.promise;
      try {
        return await operation(decision.resolve);
      } finally {
        decision.resolve();
      }
    });
    mutationTail = result.catch(() => undefined);
    return result;
  };
  // reconcile 先释放工作区 server、等其他 server 握手后再重新连接；这段时间内对它的请求等它重连。
  const reconnecting = new Map<string, Promise<void>>();
  const settledAdmission = async (name: string): Promise<void> => {
    for (let current = deciding; ; current = deciding) {
      await current;
      const pending = reconnecting.get(name);
      if (pending) await pending;
      else if (current === deciding) return;
    }
  };
  const blockedStatus = (config: McpServerConfig): McpServerStatus => ({
    status: config.enabled === false ? "disabled" : "untrusted",
    transport: config.type,
    toolCount: 0,
    updatedAt: new Date().toISOString(),
  });
  // 明确可信来源保持快路径；工作区来源的新动作必须看当前授权，不能永久沿用首次连接结果。
  const isAdmitted = (name: string) =>
    !isClosed() && configurations.has(name) && !blocked.has(name);
  async function admitted(name: string): Promise<boolean> {
    const config = configurations.get(name);
    if (!config) return false;
    const allowed = config.enabled !== false && (await authority.allows(name, config));
    if (isClosed() || configurations.get(name) !== config) return false;
    if (allowed) {
      blocked.delete(name);
      return true;
    }
    blocked.set(name, blockedStatus(config));
    return false;
  }
  const requestAdmitted = (name: string): Promise<boolean> | boolean => {
    const config = configurations.get(name);
    if (config?.source && config.source.kind !== "workspace") return isAdmitted(name);
    return admitted(name);
  };
  const requestMethods = new Set([
    "callTool",
    "readResource",
    "listResources",
    "listResourceTemplates",
    "subscribeResource",
  ]);
  return new Proxy(port, {
    get(raw, key) {
      if (key === "refreshWorkspaceTrustAdmission") return refreshWorkspaceTrustAdmission;
      if (key === "close")
        return async () => {
          closed = true;
          configurations.clear();
          blocked.clear();
          await raw.close();
        };
      if (key === "disconnectServer")
        return (name: string) =>
          mutate(async (decided) => {
            configurations.delete(name);
            blocked.delete(name);
            decided();
            return raw.disconnectServer(name);
          });
      if (key === "connectServer")
        return async (name: string, config: McpServerConfig, options = {}) => {
          // 审核、摘要与传输使用同一不可变副本，调用方修改原对象不能批准 A 后执行 B。
          const frozen = JSON.parse(JSON.stringify(config)) as McpServerConfig;
          return mutate(async (decided) => {
            configurations.set(name, frozen);
            // 工作区声明检查完成前默认拒绝；明确的用户/插件来源保持原准入语义。
            if (frozen.enabled === false || !frozen.source || frozen.source.kind === "workspace")
              blocked.set(name, blockedStatus(frozen));
            else blocked.delete(name);
            const allowed = await admitted(name);
            decided();
            if (!allowed || isClosed()) {
              if (isClosed()) throw new Error("MCP port is closed");
              await raw.disconnectServer(name);
              return blocked.get(name)!;
            }
            return raw.connectServer(name, frozen, { ...options, ...target });
          });
        };
      if (key === "connectConfiguredServers")
        return async (servers: Record<string, McpServerConfig>, options = {}) => {
          const frozen = JSON.parse(JSON.stringify(servers)) as Record<string, McpServerConfig>;
          return mutate(async (decided) => {
            configurations.clear();
            blocked.clear();
            for (const [name, config] of Object.entries(frozen)) {
              configurations.set(name, config);
              if (config.enabled === false || !config.source || config.source.kind === "workspace")
                blocked.set(name, blockedStatus(config));
            }
            const accepted: Record<string, McpServerConfig> = {};
            const workspaceServers: Record<string, McpServerConfig> = {};
            for (const [name, config] of Object.entries(frozen)) {
              if (!(await admitted(name))) continue;
              if (
                config.source?.kind === "workspace" ||
                (!config.source && (await authority.inspect())[name])
              )
                workspaceServers[name] = config;
              else accepted[name] = config;
            }
            const reconnected = Promise.withResolvers<void>();
            for (const name of Object.keys(workspaceServers))
              reconnecting.set(name, reconnected.promise);
            decided();
            try {
              if (isClosed()) throw new Error("MCP port is closed");
              await raw.connectConfiguredServers(accepted, { ...options, ...target });
              // 普通 MCP 的慢握手不能让工作区授权检查提前；每个实际连接前再验一次。
              await Promise.all(
                Object.entries(workspaceServers).map(async ([name, config]) => {
                  if ((await admitted(name)) && !isClosed())
                    await raw.connectServer(name, config, { ...options, ...target });
                }),
              );
              const statuses = { ...(await raw.status()), ...Object.fromEntries(blocked) };
              const tools = (await raw.listTools()).filter(
                (tool) => !blocked.has(tool.serverName) && configurations.has(tool.serverName),
              );
              return { statuses, tools };
            } finally {
              for (const name of Object.keys(workspaceServers))
                if (reconnecting.get(name) === reconnected.promise) reconnecting.delete(name);
              reconnected.resolve();
            }
          });
        };
      if (key === "status")
        return async () => {
          return { ...(await raw.status()), ...Object.fromEntries(blocked) };
        };
      if (key === "listTools")
        return async () => {
          const allowed = new Set<string>();
          for (const name of configurations.keys()) if (isAdmitted(name)) allowed.add(name);
          return (await raw.listTools()).filter((tool) => allowed.has(tool.serverName));
        };
      const method = Reflect.get(raw, key, raw);
      if (typeof method !== "function") return method;
      if (requestMethods.has(String(key)))
        return async (request: { serverName: string }, ...args: unknown[]) => {
          await settledAdmission(request.serverName);
          if (!(await requestAdmitted(request.serverName)))
            throw new Error("workspace_mcp_pending_trust");
          return method.call(raw, request, ...args);
        };
      if (key === "pingServer")
        return async (name: string, ...args: unknown[]) => {
          await settledAdmission(name);
          return (await requestAdmitted(name)) ? method.call(raw, name, ...args) : false;
        };
      if (key === "appConnectionSnapshot")
        return (name: string) => (blocked.has(name) ? null : method.call(raw, name));
      if (key === "waitForAppConnection")
        return async (name: string) => (isAdmitted(name) ? method.call(raw, name) : null);
      // 按 subscriber 释放只清理已有订阅；执行授权失败不能阻止 MCP App 生命周期收尾。
      return method.bind(raw);
    },
  });
}
