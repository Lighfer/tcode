import { createMcpConnectionLifecycle, type PoolEntry } from "./connection-lifecycle.js";
import {
  connectionKey,
  createConnectionContext,
  type McpConnectionContext,
} from "./connection-config.js";
import { createLeaseCancellation } from "./lease-cancellation.js";
import { createLeaseToolTableVersion } from "./tool-table-version.js";
import { withActiveMcpCall } from "./connection-activity.js";
import { describeMcpCloseError } from "./physical-resource-close.js";
import type {
  Logger,
  McpCallToolOptions,
  McpCallToolRequest,
  McpConnectOptions,
  McpConnectionSnapshot,
  McpPort,
  McpReadResourceRequest,
  McpReadResourceResult,
  McpServerConfig,
  McpServerStatus,
  McpServerToolSnapshot,
  McpToolCallResult,
  McpToolDescriptor,
  McpWaitForServerOptions,
} from "@tcode/contracts";
import type { McpTelemetryTracker } from "./telemetry.js";

export type { McpConnectionContext };

const DEFAULT_IDLE_GRACE_MS = 30_000;

export interface CreateMcpAdapterForPoolInput {
  connectionContext: McpConnectionContext;
  config: McpServerConfig;
  serverName: string;
  workingDirectory?: string;
  workspaceKey?: string;
}

export interface McpConnectionPoolOptions {
  createAdapter(input: CreateMcpAdapterForPoolInput): McpPort;
  idleGraceMs?: number;
  logger?: Logger;
  telemetry?: McpTelemetryTracker;
}

export type McpServerConfigResolver = (input: {
  serverName: string;
  config: McpServerConfig;
  connectOptions: McpConnectOptions;
}) => Promise<McpServerConfig | undefined>;

export interface McpConnectionLeaseOptions {
  leaseId?: string;
  sessionId?: string;
  resolveServerConfig?: McpServerConfigResolver;
}

export interface McpConnectionPool {
  acquireLease(options?: McpConnectionLeaseOptions): McpPort;
  setServerMaintenance(serverName: string, paused: boolean): Promise<number>;
  close(): Promise<void>;
  stats(): { activeConnections: number; pendingCloseConnections: number };
}

/** 管理物理连接及引用；会话取消、插件维护与关闭沿同一连接记录结算，不接管运行时准入。 */
export function createMcpConnectionPool(options: McpConnectionPoolOptions): McpConnectionPool {
  const entries = new Map<string, PoolEntry>();
  const idleGraceMs = options.idleGraceMs ?? DEFAULT_IDLE_GRACE_MS;
  const logger = options.logger?.child({ module: "adapters.mcp.pool" });
  let closed = false;
  let leaseSequence = 0;
  const maintenance = new Set<string>();
  const maintenanceGeneration = new Map<string, number>();
  const snapshotListeners = new Set<() => void>();
  const notifySnapshot = () => {
    for (const listener of snapshotListeners) {
      try {
        listener();
      } catch (error) {
        logger?.error(
          "MCP snapshot listener failed",
          error instanceof Error ? error : new Error(String(error)),
          { event: "mcp.snapshot.listener_failed" },
        );
      }
    }
  };

  const { closeEntry, closeIdleEntry, scheduleClose, revalidateEntry } =
    createMcpConnectionLifecycle({
      entries,
      idleGraceMs,
      logger,
      telemetry: options.telemetry,
    });

  const acquireLease = (leaseOptions: McpConnectionLeaseOptions = {}): McpPort => {
    if (closed) throw new Error("MCP connection pool is closed");
    const leaseId = `${++leaseSequence}:${leaseOptions.leaseId ?? "lease"}`;

    const appListeners = new Map<string, Set<{ listener: () => void; off: () => void }>>();

    const invalidateApps = (serverName: string) => {
      const watchers = appListeners.get(serverName);
      appListeners.delete(serverName);
      for (const watcher of watchers ?? []) {
        watcher.off();
        watcher.listener();
      }
    };
    const sessionId = leaseOptions.sessionId?.trim() || undefined;
    const leased = new Map<string, string>();
    const configuredServers = new Map<string, McpServerConfig>();
    const connectionOptions = new Map<string, McpConnectOptions>();
    const restoring = new Map<string, Promise<PoolEntry>>();
    // 经本租约登记的资源订阅：serverName → JSON [uri, subscriberKey]。
    const subscriptions = new Map<string, Set<string>>();
    const releaseSubscriptions = (serverName: string, adapter: McpPort): void => {
      const keys = subscriptions.get(serverName);
      subscriptions.delete(serverName);
      if (!adapter.unsubscribeResource) return;
      for (const item of keys ?? []) {
        const [uri, subscriberKey] = JSON.parse(item) as [string, string];
        void adapter.unsubscribeResource({ serverName, uri, subscriberKey }).catch(() => undefined);
      }
    };
    let leaseClosed = false;
    const {
      assertOpen,
      callerSignal,
      wait,
      close: cancelLease,
    } = createLeaseCancellation(() => closed);
    let leaseClose: Promise<void> | undefined;
    const leaseListeners = new Set<() => void>();
    let sessionStartupReported = false;
    // 工具表版本按租约合成，规则见 pool-lifecycle.spec.md「工具表版本」。
    const toolTableVersion = createLeaseToolTableVersion();

    const requireEntry = (serverName: string): PoolEntry => {
      assertOpen();
      if (maintenance.has(serverName)) throw new Error("共享 MCP 宿主正在维护，请稍后重试");
      const key = leased.get(serverName);
      const entry = key ? entries.get(key) : undefined;
      if (!entry || entry.controller.signal.aborted)
        throw new Error(`MCP server is not leased by this session: ${serverName}`);
      return entry;
    };

    const release = (
      serverName: string,
      dispose = false,
      immediate = false,
    ): Promise<void> | undefined => {
      const key = leased.get(serverName);
      if (!key) return;
      leased.delete(serverName);
      queueMicrotask(notifySnapshot);
      invalidateApps(serverName);
      connectionOptions.delete(serverName);
      const entry = entries.get(key);
      if (!entry) return;
      releaseSubscriptions(serverName, entry.adapter);
      if (entry.refs.delete(leaseId)) {
        options.telemetry?.releaseOwner({
          connectionId: entry.connectionContext.mcpConnectionId,
          ownerId: leaseId,
        });
        logger?.info("MCP connection lease released", {
          ...entry.connectionContext,
          event: "mcp.pool.lease.released",
          mcpLeaseId: leaseId,
          mcpServerName: serverName,
          refCount: entry.refs.size,
          ...(sessionId ? { sessionId } : {}),
        });
      }
      if (entry.refs.size === 0) {
        if (dispose) closeIdleEntry(entry);
        else if (immediate && entry.connectionContext.mcpIsolation === "session") {
          // 失败时保留原租约的资源引用，重试 close 才能再次等待同一物理连接关闭。
          leased.set(serverName, key);
          return closeEntry(entry).then(() => {
            if (leased.get(serverName) === key) leased.delete(serverName);
          });
        } else scheduleClose(entry);
      }
    };

    const acquire = async (
      serverName: string,
      config: McpServerConfig,
      connectOptions: McpConnectOptions = {},
    ): Promise<McpServerStatus> => {
      assertOpen();
      const signal = callerSignal(connectOptions.signal);
      signal.throwIfAborted();
      if (maintenance.has(serverName)) throw new Error("共享 MCP 宿主正在维护，请稍后重试");
      const key = connectionKey({
        config,
        connectOptions,
        leaseId,
        serverName,
      });
      const previousKey = leased.get(serverName);
      let entry = entries.get(key);
      // 命中已中止的记录说明它正在关闭，或上次关闭失败后保留了下来。等待同一次 closeEntry，
      // 记录删除后再按新连接创建；仍失败就带真实原因拒绝，不使用已中止的连接。
      while (entry?.controller.signal.aborted) {
        try {
          await wait(closeEntry(entry), signal);
        } catch (error) {
          if (signal.aborted) throw error;
          throw new Error(
            `MCP 物理连接关闭失败，无法重新连接 ${serverName}: ${describeMcpCloseError(error)}`,
            { cause: error },
          );
        }
        assertOpen();
        signal.throwIfAborted();
        if (maintenance.has(serverName)) throw new Error("共享 MCP 宿主正在维护，请稍后重试");
        entry = entries.get(key);
      }
      const reused = entry !== undefined;
      let ownerAdded = false;
      if (entry) {
        if (entry.closeTimer) clearTimeout(entry.closeTimer);
        entry.closeTimer = undefined;
        const previousRefCount = entry.refs.size;
        entry.refs.add(leaseId);
        ownerAdded = entry.refs.size !== previousRefCount;
      } else {
        // 过去 pool、adapter 和 stdio PID 的日志彼此没有稳定关联键，无法从一个
        // session 追到实际 MCP 子进程。连接上下文在 entry 创建时固定，后续 lease 共用同一 ID。
        const connectionContext = createConnectionContext({
          config,
          connectOptions,
          sessionId,
        });
        options.telemetry?.registerConnection({
          connectionId: connectionContext.mcpConnectionId,
          isolation: connectionContext.mcpIsolation,
          serverName,
          ...(config.source
            ? {
                source:
                  config.source.kind === "user" || config.source.kind === "workspace"
                    ? "custom"
                    : config.source.kind,
              }
            : {}),
        });
        const adapter = options.createAdapter({
          connectionContext,
          config,
          serverName,
          workingDirectory: connectOptions.workingDirectory,
          ...(connectOptions.workspaceKey ? { workspaceKey: connectOptions.workspaceKey } : {}),
        });
        // 共享连接不能继承首个会话的 signal，否则该会话取消会中断其它租约。
        const controller = new AbortController();
        adapter.onSnapshotChanged?.(notifySnapshot);
        entry = {
          activeCalls: 0,
          adapter,
          connectionContext,
          controller,
          connecting: adapter.connectServer(serverName, config, {
            ...connectOptions,
            signal: controller.signal,
          }),
          key,
          refs: new Set([leaseId]),
          serverName,
        };
        entries.set(key, entry);
        ownerAdded = true;
        logger?.info("MCP pooled connection created", {
          ...connectionContext,
          event: "mcp.pool.connection.created",
          mcpServerName: serverName,
          transport: config.type,
        });
      }
      if (previousKey && previousKey !== key) {
        invalidateApps(serverName);
        const previous = entries.get(previousKey);
        if (previous) {
          releaseSubscriptions(serverName, previous.adapter);
          if (previous.refs.delete(leaseId)) {
            options.telemetry?.releaseOwner({
              connectionId: previous.connectionContext.mcpConnectionId,
              ownerId: leaseId,
            });
            logger?.info("MCP connection lease released", {
              ...previous.connectionContext,
              event: "mcp.pool.lease.released",
              mcpLeaseId: leaseId,
              mcpServerName: serverName,
              refCount: previous.refs.size,
              ...(sessionId ? { sessionId } : {}),
            });
            if (previous.refs.size === 0) void closeEntry(previous);
          }
        }
      }
      leased.set(serverName, key);
      configuredServers.set(serverName, config);
      connectionOptions.set(serverName, { ...connectOptions });
      queueMicrotask(notifySnapshot);
      if (ownerAdded) {
        options.telemetry?.acquireOwner({
          connectionId: entry.connectionContext.mcpConnectionId,
          ownerId: leaseId,
          ...(sessionId ? { sessionId } : {}),
        });
      }
      if (previousKey !== key) {
        // workspace 隔离连接会被多个 session 共享，不能把首个 session 记成唯一 owner；
        // 单独记录 lease 生命周期才能准确表达多对一关系。
        logger?.info("MCP connection lease acquired", {
          ...entry.connectionContext,
          event: "mcp.pool.lease.acquired",
          mcpLeaseId: leaseId,
          mcpServerName: serverName,
          refCount: entry.refs.size,
          ...(sessionId ? { sessionId } : {}),
        });
      }
      // 引用先于异步探测登记，关闭交错时不会留下未释放的迟到引用。
      if (reused && connectOptions.revalidate)
        await wait(revalidateEntry(entry, config, connectOptions), signal);
      return await wait(entry.connecting, signal);
    };

    const getEntryForCall = (serverName: string): PoolEntry | Promise<PoolEntry> => {
      if (maintenance.has(serverName)) throw new Error("共享 MCP 宿主正在维护，请稍后重试");
      const key = leased.get(serverName);
      const current = key ? entries.get(key) : undefined;
      if (current) return current;
      const config = configuredServers.get(serverName);
      if (closed || leaseClosed || !key || !config || !maintenanceGeneration.has(serverName))
        return requireEntry(serverName);
      const pending = restoring.get(serverName);
      if (pending) return pending;
      const generation = maintenanceGeneration.get(serverName);
      const restore = (async () => {
        const connectOptions = connectionOptions.get(serverName) ?? {};
        // 会话只初始化一次 MCP；目录维护后由原配置来源重新装配，不能复用旧插件路径。
        const refreshed = leaseOptions.resolveServerConfig
          ? await leaseOptions.resolveServerConfig({ serverName, config, connectOptions })
          : config;
        if (
          closed ||
          leaseClosed ||
          maintenance.has(serverName) ||
          generation !== maintenanceGeneration.get(serverName)
        )
          throw new Error("共享 MCP 宿主维护状态已变更，请重试当前调用");
        if (!refreshed) throw new Error("共享 MCP 宿主当前不可用，请检查插件启用状态");
        await acquire(serverName, refreshed, connectOptions);
        if (closed || leaseClosed || generation !== maintenanceGeneration.get(serverName))
          throw new Error("共享 MCP 宿主维护状态已变更，请重试当前调用");
        return requireEntry(serverName);
      })();
      restoring.set(serverName, restore);
      return restore.finally(() => {
        if (restoring.get(serverName) === restore) restoring.delete(serverName);
      });
    };

    const snapshot = async (): Promise<McpConnectionSnapshot> => {
      assertOpen();
      const statuses: Record<string, McpServerStatus> = {};
      const tools: McpToolDescriptor[] = [];
      for (const [serverName, key] of leased) {
        const entry = entries.get(key);
        if (!entry) continue;
        const status = (await entry.adapter.status())[serverName];
        if (status) statuses[serverName] = status;
        tools.push(...(await entry.adapter.listTools()));
      }
      assertOpen();
      if (sessionId && !sessionStartupReported) {
        sessionStartupReported = true;
        const enabledServers = Array.from(configuredServers).filter(
          ([, config]) => config.enabled !== false,
        );
        const connectedCount = enabledServers.filter(
          ([serverName]) => statuses[serverName]?.status === "connected",
        ).length;
        options.telemetry?.recordSessionStartup({
          configuredCount: enabledServers.length,
          connectedCount,
          failedCount: enabledServers.length - connectedCount,
          processCount: enabledServers.filter(
            ([serverName, config]) =>
              config.type === "stdio" && statuses[serverName]?.status === "connected",
          ).length,
          sessionId,
        });
      }
      return { statuses, tools };
    };

    // 修复原因：App 连接身份必须只有一种格式。waitForAppConnection 曾直接返回 adapter 原始快照，
    // appConnectionSnapshot 却带租约连接前缀；MCP App 打开时比较两者 identity，经 pool 的连接
    // 永远判为"连接不可用"（Windows E2E 插件沙箱握手失败，日志可见两种 identity）。
    const toLeaseSnapshot = (
      entry: PoolEntry,
      snapshot: { identity: string; generation: number } | null | undefined,
    ) =>
      snapshot
        ? {
            ...snapshot,
            identity: `${entry.connectionContext.mcpConnectionId}:${snapshot.identity}`,
          }
        : null;

    return {
      async waitForAppConnection(serverName) {
        const key = leased.get(serverName);
        if (!key) return null;
        const entry = entries.get(key);
        if (!entry) return null;
        // 连接任务归 adapter 的连接记录；同一 entry 内的重连由 adapter 按连接代际判定。
        try {
          const source = entry.adapter.waitForAppConnection
            ? await wait(entry.adapter.waitForAppConnection(serverName))
            : (entry.adapter.appConnectionSnapshot?.(serverName) ?? null);
          // 共享连接可能仍被其它会话持有；等待结束不能复活已释放或换源的本会话 lease。
          return !leaseClosed && leased.get(serverName) === key && entries.get(key) === entry
            ? toLeaseSnapshot(entry, source)
            : null;
        } catch (error) {
          if (leaseClosed) return null;
          throw error;
        }
      },
      onSnapshotChanged(listener) {
        snapshotListeners.add(listener);
        leaseListeners.add(listener);
        return () => {
          snapshotListeners.delete(listener);
          leaseListeners.delete(listener);
        };
      },
      appConnectionSnapshot(serverName) {
        const key = leased.get(serverName);
        const entry = key ? entries.get(key) : undefined;
        return entry
          ? toLeaseSnapshot(entry, entry.adapter.appConnectionSnapshot?.(serverName))
          : null;
      },
      onAppConnectionInvalidated(serverName, listener) {
        const entry = requireEntry(serverName);
        const watchers = appListeners.get(serverName) ?? new Set();
        const watcher = {
          listener,
          off: entry.adapter.onAppConnectionInvalidated?.(serverName, listener) ?? (() => {}),
        };
        watchers.add(watcher);
        appListeners.set(serverName, watchers);
        return () => {
          watcher.off();
          watchers.delete(watcher);
          if (!watchers.size) appListeners.delete(serverName);
        };
      },
      async callTool(
        request: McpCallToolRequest,
        callOptions?: McpCallToolOptions,
      ): Promise<McpToolCallResult> {
        const candidate = getEntryForCall(request.serverName);
        const entry = candidate instanceof Promise ? await candidate : candidate;
        if (requireEntry(request.serverName) !== entry)
          throw new Error("共享 MCP 宿主连接已变更，请重试当前调用");
        entry.activeCalls++;
        try {
          const signal = callerSignal(callOptions?.signal);
          if (!callOptions?.appConnection)
            return await entry.adapter.callTool(request, {
              ...callOptions,
              signal,
              retryAllowed: () =>
                leased.get(request.serverName) === entry.key &&
                entries.get(entry.key) === entry &&
                callOptions?.retryAllowed?.() !== false,
            });
          const current = entry.adapter.appConnectionSnapshot?.(request.serverName);
          if (
            !current ||
            `${entry.connectionContext.mcpConnectionId}:${current.identity}` !==
              callOptions.appConnection.identity ||
            current.generation !== callOptions.appConnection.generation
          )
            throw new Error("MCP App connection changed");
          return await entry.adapter.callTool(request, {
            ...callOptions,
            signal,
            appConnection: current,
          });
        } finally {
          entry.activeCalls--;
        }
      },
      async readResource(
        request: McpReadResourceRequest,
        callOptions?: McpCallToolOptions,
      ): Promise<McpReadResourceResult> {
        const entry = requireEntry(request.serverName);
        const adapter = entry.adapter;
        if (!adapter.readResource) {
          throw new Error(`MCP adapter does not support resources: ${request.serverName}`);
        }
        return await withActiveMcpCall(entry, () =>
          adapter.readResource!(request, {
            ...callOptions,
            signal: callerSignal(callOptions?.signal),
          }),
        );
      },
      // 资源列表与订阅经同一 entry 的 adapter；登记表在 adapter（连接层）里，多 session 共享。
      async listResources(request, callOptions) {
        const entry = requireEntry(request.serverName);
        const adapter = entry.adapter;
        if (!adapter.listResources) {
          throw new Error(`MCP adapter does not support resources: ${request.serverName}`);
        }
        return await withActiveMcpCall(entry, () =>
          adapter.listResources!(request, {
            ...callOptions,
            signal: callerSignal(callOptions?.signal),
          }),
        );
      },
      async listResourceTemplates(request, callOptions) {
        const entry = requireEntry(request.serverName);
        const adapter = entry.adapter;
        if (!adapter.listResourceTemplates) {
          throw new Error(`MCP adapter does not support resources: ${request.serverName}`);
        }
        return await withActiveMcpCall(entry, () =>
          adapter.listResourceTemplates!(request, {
            ...callOptions,
            signal: callerSignal(callOptions?.signal),
          }),
        );
      },
      async subscribeResource(request, callOptions) {
        const entry = requireEntry(request.serverName);
        const adapter = entry.adapter;
        if (!adapter.subscribeResource) {
          throw new Error(`MCP adapter does not support resources: ${request.serverName}`);
        }
        const keys = subscriptions.get(request.serverName) ?? new Set<string>();
        subscriptions.set(
          request.serverName,
          keys.add(JSON.stringify([request.uri, request.subscriberKey])),
        );
        await withActiveMcpCall(entry, () =>
          adapter.subscribeResource!(request, {
            ...callOptions,
            signal: callerSignal(callOptions?.signal),
          }),
        );
      },
      async unsubscribeResource(request, callOptions) {
        const entry = requireEntry(request.serverName);
        const adapter = entry.adapter;
        subscriptions
          .get(request.serverName)
          ?.delete(JSON.stringify([request.uri, request.subscriberKey]));
        if (!adapter.unsubscribeResource) return;
        await withActiveMcpCall(entry, () =>
          adapter.unsubscribeResource!(request, {
            ...callOptions,
            signal: callerSignal(callOptions?.signal),
          }),
        );
      },
      async unsubscribeResourcesBySubscriber(prefix) {
        for (const keys of subscriptions.values())
          for (const item of keys)
            if ((JSON.parse(item) as [string, string])[1].startsWith(prefix)) keys.delete(item);
        let released = 0;
        const seen = new Set<string>();
        for (const key of leased.values()) {
          if (seen.has(key)) continue;
          seen.add(key);
          const adapter = entries.get(key)?.adapter;
          if (adapter?.unsubscribeResourcesBySubscriber) {
            released += await adapter.unsubscribeResourcesBySubscriber(prefix);
          }
        }
        return released;
      },
      async close(): Promise<void> {
        if (leaseClose) return leaseClose;
        leaseClosed = true;
        cancelLease();
        for (const listener of leaseListeners) snapshotListeners.delete(listener);
        leaseListeners.clear();
        // release 在失败可重试关闭期间会保留 key；先取快照，避免遍历中的删除/重插不断延长迭代。
        leaseClose = Promise.all(
          Array.from(leased.keys()).map((serverName) => release(serverName, false, true)),
        ).then(() => undefined);
        const currentClose = leaseClose;
        void currentClose.catch(() => {
          if (leaseClose === currentClose) leaseClose = undefined;
        });
        return leaseClose;
      },
      async connectConfiguredServers(
        servers: Record<string, McpServerConfig>,
        connectOptions: McpConnectOptions = {},
      ): Promise<McpConnectionSnapshot> {
        assertOpen();
        configuredServers.clear();
        for (const [serverName, config] of Object.entries(servers)) {
          configuredServers.set(serverName, config);
        }
        const configuredNames = new Set(Object.keys(servers));
        for (const serverName of Array.from(leased.keys())) {
          if (!configuredNames.has(serverName)) release(serverName, true);
        }
        await Promise.all(
          Object.entries(servers).map(([serverName, config]) =>
            acquire(serverName, config, connectOptions),
          ),
        );
        return await snapshot();
      },
      async connectServer(
        serverName: string,
        config: McpServerConfig,
        connectOptions: McpConnectOptions = {},
      ): Promise<McpServerStatus> {
        return await acquire(serverName, config, connectOptions);
      },
      async disconnectServer(serverName: string): Promise<McpServerStatus | undefined> {
        const key = leased.get(serverName);
        const entry = key ? entries.get(key) : undefined;
        const status = entry ? (await entry.adapter.status())[serverName] : undefined;
        release(serverName);
        return status
          ? {
              ...status,
              status: "disconnected",
              toolCount: 0,
              updatedAt: new Date().toISOString(),
            }
          : undefined;
      },
      async listTools(): Promise<McpToolDescriptor[]> {
        return (await snapshot()).tools;
      },
      toolListRevision(): number {
        return toolTableVersion.read(
          leased.values(),
          (key) => entries.get(key)?.adapter.toolListRevision?.() ?? 0,
        );
      },
      getToolSnapshot(): Record<string, McpServerToolSnapshot> {
        const result: Record<string, McpServerToolSnapshot> = {};
        for (const [serverName, key] of leased) {
          const entry = entries.get(key);
          if (!entry) continue;
          const adapterSnapshot = entry.adapter.getToolSnapshot();
          const current = adapterSnapshot[serverName];
          if (current) {
            result[serverName] = current.toolsVersion
              ? {
                  ...current,
                  toolsVersion: `${entry.connectionContext.mcpConnectionId}:${current.toolsVersion}`,
                }
              : current;
          }
        }
        return result;
      },
      async waitForServer(
        serverName: string,
        waitOptions: McpWaitForServerOptions,
      ): Promise<{ timedOut: boolean }> {
        waitOptions.signal?.throwIfAborted();
        const key = leased.get(serverName);
        const entry = key ? entries.get(key) : undefined;
        if (!entry) return { timedOut: false };
        return (
          (await entry.adapter.waitForServer?.(serverName, waitOptions)) ?? { timedOut: false }
        );
      },
      async pingServer(serverName: string, pingOptions?: { timeoutMs?: number }): Promise<boolean> {
        const key = leased.get(serverName);
        const entry = key ? entries.get(key) : undefined;
        if (!entry) return false;
        return (await entry.adapter.pingServer?.(serverName, pingOptions)) ?? true;
      },
      async status(): Promise<Record<string, McpServerStatus>> {
        return (await snapshot()).statuses;
      },
    };
  };

  return {
    acquireLease,
    async setServerMaintenance(serverName, paused) {
      if (!paused) {
        maintenance.delete(serverName);
        return 0;
      }
      if (maintenance.has(serverName)) return 0;
      const selected = Array.from(entries.values()).filter(
        (entry) => entry.serverName === serverName,
      );
      // 共享宿主还承载 Browser Use；先检查全部调用，再关闭连接，避免只释放了一部分。
      if (selected.some((entry) => entry.activeCalls > 0))
        throw new Error("共享 MCP 宿主正在执行工具，请等待任务结束后修改插件");
      maintenance.add(serverName);
      maintenanceGeneration.set(serverName, (maintenanceGeneration.get(serverName) ?? 0) + 1);
      try {
        await Promise.all(selected.map((entry) => closeEntry(entry)));
        return selected.length;
      } catch (error) {
        maintenance.delete(serverName);
        throw error;
      }
    },
    async close(): Promise<void> {
      closed = true;
      const pending = Array.from(entries.values());
      await Promise.all(pending.map((entry) => closeEntry(entry)));
    },
    stats() {
      return {
        activeConnections: entries.size,
        pendingCloseConnections: Array.from(entries.values()).filter(
          (entry) => entry.refs.size === 0,
        ).length,
      };
    },
  };
}
