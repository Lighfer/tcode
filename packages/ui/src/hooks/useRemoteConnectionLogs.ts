import { useCallback, useEffect, useRef, useState } from "react";
import {
  getRemoteTransferProgressKey,
  normalizeRemoteConnectionLogMessage,
  type RemoteConnectionOperation,
  type RemoteConnectionRuntimeLog,
  type RemoteOperationPhase,
} from "@tcode/shared";
import { usePlatform } from "@/hooks/usePlatform.js";

export { normalizeRemoteConnectionLogMessage };

export interface RemoteConnectionLogEntry {
  id: string;
  level: "info" | "success" | "warn" | "error";
  phase?: RemoteOperationPhase;
  message: string;
  timestamp: string;
}

export function appendRemoteConnectionRuntimeLog(
  currentLogs: RemoteConnectionLogEntry[],
  incoming: {
    id: string;
    level: RemoteConnectionLogEntry["level"];
    phase?: RemoteOperationPhase;
    message: string;
    timestamp: string;
  },
): RemoteConnectionLogEntry[] {
  const incomingProgressKey = getRemoteTransferProgressKey(incoming.message);
  if (incomingProgressKey) {
    let matchingProgressIndex = -1;
    for (let index = currentLogs.length - 1; index >= 0; index -= 1) {
      const currentLog = currentLogs[index];
      if (currentLog && getRemoteTransferProgressKey(currentLog.message) === incomingProgressKey) {
        matchingProgressIndex = index;
        break;
      }
    }

    if (matchingProgressIndex >= 0) {
      const matchingLog = currentLogs[matchingProgressIndex];
      if (matchingLog) {
        // 上传多个 remote 资源时不同文件的进度会交错到达，只合并相邻进度行时，
        // 同一文件稍后再更新就会追加成一长串速度行。这里按“传输类型 + 文件标识”在整个日志窗口内去重，
        // 并把最新进度移到末尾，保证每个活跃传输只占一行且最新速度始终靠近可视区域底部。
        return [
          ...currentLogs.slice(0, matchingProgressIndex),
          ...currentLogs.slice(matchingProgressIndex + 1),
          {
            ...matchingLog,
            level: incoming.level,
            phase: incoming.phase ?? matchingLog.phase,
            message: incoming.message,
            timestamp: incoming.timestamp,
          },
        ];
      }
    }
  }

  return [
    ...currentLogs,
    {
      id: incoming.id,
      level: incoming.level,
      ...(incoming.phase ? { phase: incoming.phase } : {}),
      message: incoming.message,
      timestamp: incoming.timestamp,
    },
  ];
}

export function remoteOperationLogsToConnectionLogEntries(
  operation: Pick<RemoteConnectionOperation, "logs">,
): RemoteConnectionLogEntry[] {
  return operation.logs.flatMap((entry, index) => {
    const message = normalizeRemoteConnectionLogMessage(entry.message);
    if (!message) {
      return [];
    }
    return [
      {
        id: `restored-${index}-${entry.timestamp}`,
        level: entry.level,
        phase: entry.phase,
        message,
        timestamp: new Date(entry.timestamp).toLocaleTimeString(undefined, {
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      },
    ];
  });
}

export function getRecoverableRemoteConnectionFailure(
  operation: RemoteConnectionOperation | null | undefined,
): { errorMessage: string; errorCode?: string; logs: RemoteConnectionLogEntry[] } | null {
  if (!operation || operation.status !== "failed") {
    return null;
  }
  const logs = remoteOperationLogsToConnectionLogEntries(operation);
  let errorMessage = operation.errorMessage?.trim() ?? "";
  if (!errorMessage) {
    for (let index = logs.length - 1; index >= 0; index -= 1) {
      const entry = logs[index];
      if (entry?.level === "error") {
        errorMessage = entry.message;
        break;
      }
    }
  }
  return {
    errorMessage,
    ...(operation.errorCode ? { errorCode: operation.errorCode } : {}),
    logs,
  };
}

/**
 * 重开向导时读取 Host 记录的上次失败操作；仅当异步返回仍属于当前打开代际时回填
 * 错误与日志。读取失败只通知调用方记录诊断，不向外抛出。
 */
export async function restoreRemoteConnectionFailureOperation<TLookup>(input: {
  lookup: TLookup;
  getOperation?: (lookup: TLookup) => Promise<RemoteConnectionOperation | null>;
  isCurrentGeneration: () => boolean;
  onRestored: (failure: {
    errorMessage: string;
    errorCode?: string;
    logs: RemoteConnectionLogEntry[];
  }) => void;
  onError?: (error: unknown) => void;
}): Promise<boolean> {
  if (!input.getOperation) return false;
  try {
    const operation = await input.getOperation(input.lookup);
    if (!input.isCurrentGeneration()) return false;
    const failure = getRecoverableRemoteConnectionFailure(operation);
    if (!failure) return false;
    input.onRestored(failure);
    return true;
  } catch (error) {
    if (!input.isCurrentGeneration()) return false;
    input.onError?.(error);
    return false;
  }
}

function shouldAcceptRemoteConnectionRuntimeLog(
  entry: Pick<RemoteConnectionRuntimeLog, "requestId">,
  activeRequestId?: string | null,
): boolean {
  const normalizedActiveRequestId = activeRequestId?.trim();
  if (!normalizedActiveRequestId) {
    return true;
  }

  return entry.requestId?.trim() === normalizedActiveRequestId;
}

export function useRemoteConnectionLogs(activeRequestId?: string | null) {
  const platform = usePlatform();
  const activeRequestIdRef = useRef(activeRequestId);
  const [connectionLogs, setConnectionLogs] = useState<RemoteConnectionLogEntry[]>([]);

  useEffect(() => {
    activeRequestIdRef.current = activeRequestId;
  }, [activeRequestId]);

  useEffect(() => {
    const unsubscribe = platform.onRemoteConnectionLog((entry) => {
      if (!shouldAcceptRemoteConnectionRuntimeLog(entry, activeRequestIdRef.current)) {
        return;
      }

      const normalizedMessage = normalizeRemoteConnectionLogMessage(entry.message);
      if (!normalizedMessage) {
        return;
      }

      setConnectionLogs((currentLogs) =>
        appendRemoteConnectionRuntimeLog(currentLogs, {
          id: `${entry.label}-${entry.timestamp}-${currentLogs.length}`,
          level: entry.level,
          ...(entry.phase ? { phase: entry.phase } : {}),
          message: normalizedMessage,
          timestamp: entry.timestamp,
        }),
      );
    });

    return unsubscribe;
  }, [platform]);

  const resetConnectionLogs = useCallback(() => {
    setConnectionLogs([]);
  }, []);

  const replaceConnectionLogs = useCallback((logs: RemoteConnectionLogEntry[]) => {
    setConnectionLogs(logs);
  }, []);

  const appendConnectionLog = (level: RemoteConnectionLogEntry["level"], message: string) => {
    setConnectionLogs((currentLogs) => [
      ...currentLogs,
      {
        id: `${Date.now()}-${currentLogs.length}`,
        level,
        message,
        timestamp: new Date().toLocaleTimeString(undefined, {
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      },
    ]);
  };

  return {
    connectionLogs,
    resetConnectionLogs,
    replaceConnectionLogs,
    appendConnectionLog,
  };
}
