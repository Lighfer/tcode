import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { atomicWritePrivateTextFile } from "@tcode/shared/node";
import {
  buildRemoteEnvironmentKey,
  getRemoteTransferProgressKey,
  isRemoteConnectionErrorCode,
  isRemoteDeployPhase,
  isRemoteOperationPhase,
  normalizeRemoteConnectionLogMessage,
  persistedRemoteConnectionOperationsSchema,
  remoteConnectionFailureLogLevel,
  sanitizeRemoteConnectionLog,
  type PersistedRemoteConnectionOperations,
  type RemoteConnectionErrorCode,
  type RemoteConnectionOperation,
  type RemoteDeployPhase,
  type RemoteOperationLogEntry,
  type RemoteOperationPhase,
  type RemoteTarget,
} from "@tcode/shared";

const MAX_PERSISTED_OPERATIONS = 100;
const MAX_LOGS_PER_OPERATION = 100;

interface OperationBinding {
  webContentsId: number;
  requestId: string;
  key: string;
  operationId: string;
}

export interface RemoteOperationLogStore {
  beginOperation(params: {
    webContentsId: number;
    requestId: string;
    target: RemoteTarget;
    timestampMs?: number;
  }): Promise<void>;
  appendLog(params: {
    webContentsId: number;
    requestId: string;
    phase?: RemoteOperationPhase;
    level: RemoteOperationLogEntry["level"];
    message: string;
    timestampMs?: number;
  }): Promise<void>;
  failOperation(params: {
    webContentsId: number;
    requestId: string;
    code?: RemoteConnectionErrorCode;
    phase?: RemoteDeployPhase;
    message: string;
    timestampMs?: number;
  }): Promise<void>;
  completeOperation(params: {
    webContentsId: number;
    requestId: string;
    message?: string;
    timestampMs?: number;
  }): Promise<void>;
  cancelOperation(params: {
    webContentsId: number;
    requestId: string;
    message?: string;
    timestampMs?: number;
  }): Promise<void>;
  getOperationForTarget(target: RemoteTarget): Promise<RemoteConnectionOperation | null>;
  getOperationForRequest(params: {
    webContentsId: number;
    requestId: string;
  }): Promise<RemoteConnectionOperation | null>;
  /** 读取最近一次写入的操作；仅在当前表单无法重建目标时用于恢复失败记录展示。 */
  getLatestOperation(): Promise<RemoteConnectionOperation | null>;
  clearWindowBindings(webContentsId: number): void;
  flush(): Promise<void>;
}

export interface CreateRemoteOperationLogStoreOptions {
  filePath: string | (() => string);
  now?: () => number;
  maxOperations?: number;
  maxLogsPerOperation?: number;
  onPersistError?: (error: unknown) => void;
}

function cloneOperation(operation: RemoteConnectionOperation): RemoteConnectionOperation {
  return {
    ...operation,
    logs: operation.logs.map((entry) => ({ ...entry })),
  };
}

function hashTarget(target: RemoteTarget): string {
  return createHash("sha256").update(buildRemoteEnvironmentKey(target)).digest("hex");
}

function clampLimit(value: number | undefined, fallback: number): number {
  if (!Number.isInteger(value) || !value || value < 1) {
    return fallback;
  }
  return Math.min(value, fallback);
}

/**
 * Main 进程持有的远端连接/升级操作日志存储。
 *
 * 内存中的最新操作是运行期事实源，磁盘文件只保存按目标环境键摘要索引的结构化记录。
 * 写入通过串行队列原子替换，调用方可在失败拒绝前读取内存结果，重新打开时可从磁盘恢复。
 */
export function createRemoteOperationLogStore(
  options: CreateRemoteOperationLogStoreOptions,
): RemoteOperationLogStore {
  const now = options.now ?? Date.now;
  const resolveFilePath = () =>
    typeof options.filePath === "function" ? options.filePath() : options.filePath;
  const maxOperations = clampLimit(options.maxOperations, MAX_PERSISTED_OPERATIONS);
  const maxLogsPerOperation = clampLimit(options.maxLogsPerOperation, MAX_LOGS_PER_OPERATION);
  const operationsByKey = new Map<string, RemoteConnectionOperation>();
  const bindings = new Map<string, OperationBinding>();
  let loaded = false;
  let loadingPromise: Promise<void> | null = null;
  let writeTail: Promise<void> = Promise.resolve();

  function bindingKey(webContentsId: number, requestId: string): string {
    return `${webContentsId}\0${requestId}`;
  }

  function reportPersistenceError(error: unknown): void {
    try {
      options.onPersistError?.(error);
    } catch {
      // 诊断回调失败不能反向中断连接流程或日志写入队列。
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (loaded) {
      return;
    }
    if (loadingPromise) {
      return loadingPromise;
    }
    loadingPromise = (async () => {
      try {
        const content = await readFile(resolveFilePath(), "utf8");
        const parsed = persistedRemoteConnectionOperationsSchema.safeParse(JSON.parse(content));
        if (!parsed.success) {
          reportPersistenceError(
            new Error(`远程操作日志文件格式无效，已忽略既有内容: ${parsed.error.message}`),
          );
        } else {
          for (const entry of parsed.data.entries.slice(-maxOperations)) {
            operationsByKey.set(entry.key, entry.operation);
          }
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException | undefined)?.code !== "ENOENT") {
          reportPersistenceError(error);
        }
      } finally {
        loaded = true;
      }
    })().finally(() => {
      loadingPromise = null;
    });
    return loadingPromise;
  }

  function trimOperations(): void {
    while (operationsByKey.size > maxOperations) {
      const oldestKey = operationsByKey.keys().next().value;
      if (oldestKey === undefined) {
        return;
      }
      operationsByKey.delete(oldestKey);
      for (const [bindingKeyValue, binding] of bindings) {
        if (binding.key === oldestKey) {
          bindings.delete(bindingKeyValue);
        }
      }
    }
  }

  function persist(): Promise<void> {
    const snapshot: PersistedRemoteConnectionOperations = {
      version: 1,
      entries: Array.from(operationsByKey, ([key, operation]) => ({
        key,
        operation: cloneOperation(operation),
      })),
    };
    const nextWrite = writeTail
      .catch(() => undefined)
      .then(() =>
        atomicWritePrivateTextFile(resolveFilePath(), `${JSON.stringify(snapshot, null, 2)}\n`),
      );
    writeTail = nextWrite;
    return nextWrite;
  }

  function findOperation(
    webContentsId: number,
    requestId: string,
  ): { binding: OperationBinding; operation: RemoteConnectionOperation } | null {
    const binding = bindings.get(bindingKey(webContentsId, requestId));
    if (!binding || binding.webContentsId !== webContentsId) {
      return null;
    }
    const operation = operationsByKey.get(binding.key);
    if (!operation || operation.operationId !== binding.operationId) {
      return null;
    }
    return { binding, operation };
  }

  function appendEntry(operation: RemoteConnectionOperation, entry: RemoteOperationLogEntry): void {
    const progressKey = getRemoteTransferProgressKey(entry.message);
    if (progressKey) {
      for (let index = operation.logs.length - 1; index >= 0; index -= 1) {
        const existing = operation.logs[index];
        if (existing && getRemoteTransferProgressKey(existing.message) === progressKey) {
          operation.logs.splice(index, 1);
          break;
        }
      }
    }
    operation.logs.push(entry);
    if (operation.logs.length > maxLogsPerOperation) {
      operation.logs.splice(0, operation.logs.length - maxLogsPerOperation);
    }
  }

  return {
    async beginOperation(params) {
      if (!loaded) await ensureLoaded();
      const key = hashTarget(params.target);
      for (const [existingBindingKey, binding] of bindings) {
        if (binding.key === key) {
          bindings.delete(existingBindingKey);
        }
      }
      const timestamp = params.timestampMs ?? now();
      const operation: RemoteConnectionOperation = {
        operationId: randomUUID(),
        targetKind: params.target.kind,
        status: "running",
        phase: "preflight",
        startedAt: timestamp,
        logs: [],
      };
      operationsByKey.delete(key);
      operationsByKey.set(key, operation);
      trimOperations();
      bindings.set(bindingKey(params.webContentsId, params.requestId), {
        webContentsId: params.webContentsId,
        requestId: params.requestId,
        key,
        operationId: operation.operationId,
      });
      await persist();
    },

    async appendLog(params) {
      if (!loaded) await ensureLoaded();
      const matched = findOperation(params.webContentsId, params.requestId);
      if (!matched) {
        return;
      }
      const message = normalizeRemoteConnectionLogMessage(
        sanitizeRemoteConnectionLog(params.message),
      );
      if (!message) {
        return;
      }
      const requestedPhase = isRemoteOperationPhase(params.phase) ? params.phase : undefined;
      const phase = requestedPhase ?? matched.operation.phase ?? "preflight";
      if (phase !== "ready" && isRemoteDeployPhase(phase)) {
        matched.operation.phase = phase;
      }
      appendEntry(matched.operation, {
        timestamp: params.timestampMs ?? now(),
        phase,
        level: params.level,
        message,
      });
      await persist();
    },

    async failOperation(params) {
      if (!loaded) await ensureLoaded();
      const matched = findOperation(params.webContentsId, params.requestId);
      if (!matched || matched.operation.status === "canceled") {
        return;
      }
      const operation = matched.operation;
      const code = isRemoteConnectionErrorCode(params.code)
        ? params.code
        : "remote-connection-unknown";
      const phase = isRemoteDeployPhase(params.phase) ? params.phase : operation.phase;
      const timestamp = params.timestampMs ?? now();
      const message =
        normalizeRemoteConnectionLogMessage(sanitizeRemoteConnectionLog(params.message)) ||
        "Remote connection failed";
      operation.status = "failed";
      operation.errorCode = code;
      operation.errorMessage = message;
      operation.finishedAt = timestamp;
      if (phase) {
        operation.phase = phase;
      }
      appendEntry(operation, {
        timestamp,
        phase: phase ?? "preflight",
        level: remoteConnectionFailureLogLevel(code),
        message,
      });
      await persist();
    },

    async completeOperation(params) {
      if (!loaded) await ensureLoaded();
      const matched = findOperation(params.webContentsId, params.requestId);
      if (!matched || matched.operation.status === "canceled") {
        return;
      }
      const operation = matched.operation;
      const timestamp = params.timestampMs ?? now();
      operation.status = "succeeded";
      operation.finishedAt = timestamp;
      delete operation.errorCode;
      delete operation.errorMessage;
      const message =
        normalizeRemoteConnectionLogMessage(
          sanitizeRemoteConnectionLog(params.message ?? "Remote connection ready"),
        ) || "Remote connection ready";
      appendEntry(operation, {
        timestamp,
        phase: "ready",
        level: "info",
        message,
      });
      await persist();
    },

    async cancelOperation(params) {
      if (!loaded) await ensureLoaded();
      const matched = findOperation(params.webContentsId, params.requestId);
      if (!matched || matched.operation.status !== "running") {
        return;
      }
      const operation = matched.operation;
      const timestamp = params.timestampMs ?? now();
      operation.status = "canceled";
      operation.finishedAt = timestamp;
      const message =
        normalizeRemoteConnectionLogMessage(
          sanitizeRemoteConnectionLog(params.message ?? "Remote connection canceled"),
        ) || "Remote connection canceled";
      appendEntry(operation, {
        timestamp,
        phase: operation.phase ?? "preflight",
        level: "warn",
        message,
      });
      await persist();
    },

    async getOperationForTarget(target) {
      if (!loaded) await ensureLoaded();
      const operation = operationsByKey.get(hashTarget(target));
      return operation ? cloneOperation(operation) : null;
    },

    async getOperationForRequest(params) {
      if (!loaded) await ensureLoaded();
      const matched = findOperation(params.webContentsId, params.requestId);
      return matched ? cloneOperation(matched.operation) : null;
    },

    async getLatestOperation() {
      if (!loaded) await ensureLoaded();
      let latest: RemoteConnectionOperation | undefined;
      for (const operation of operationsByKey.values()) {
        latest = operation;
      }
      return latest ? cloneOperation(latest) : null;
    },

    clearWindowBindings(webContentsId) {
      for (const [key, binding] of bindings) {
        if (binding.webContentsId === webContentsId) {
          bindings.delete(key);
        }
      }
    },

    async flush() {
      await ensureLoaded();
      await writeTail;
    },
  };
}
