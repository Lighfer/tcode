import { useEffect, useMemo, useRef, useState } from "react";
import type { RemoteWorkspaceSessionEntry } from "@tcode/shared";
import { SearchIcon } from "lucide-react";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { formatRemoteWorkspaceActionError } from "@/lib/remoteConnectionPresentationErrors.js";
import {
  matchesRemoteConnectionSearch,
  projectRemoteConnectionHistory,
  reconcileRemoteConnectionOrder,
} from "./remoteConnectionHistory.js";

/** 只投影历史与现有连接；操作沿 Root 重连入口，局部状态不充当连接事实。 */
export function RemoteConnectionHistoryList({
  history,
  onOpen,
  onSelected,
}: {
  history: readonly RemoteWorkspaceSessionEntry[];
  onOpen: (workspaceIdentity: string) => Promise<void>;
  onSelected: () => void;
}) {
  const { intl } = useTCodeIntl();
  const bindings = useRemoteWorkspaceSessionStore((state) => state.sessionIdByWorkspaceIdentity);
  const sessions = useRemoteWorkspaceSessionStore((state) => state.sessionsById);
  const [query, setQuery] = useState(""),
    [order, setOrder] = useState<readonly string[] | null>(null),
    [pending, setPending] = useState<string | null>(null),
    [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const rows = useMemo(
    () => projectRemoteConnectionHistory(history, bindings, sessions),
    [history, bindings, sessions],
  );
  const nextOrder = reconcileRemoteConnectionOrder(order, rows);
  if (order !== nextOrder) setOrder(nextOrder);
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const visible = nextOrder.flatMap((key) => {
    const row = byKey.get(key);
    return row && matchesRemoteConnectionSearch(query, row.searchFields) ? [row] : [];
  });
  const open = async (key: string) => {
    setPending(key);
    setError("");
    try {
      await onOpen(key);
      if (mounted.current) onSelected();
    } catch (cause) {
      if (mounted.current) setError(formatRemoteWorkspaceActionError(cause, intl.formatMessage));
    } finally {
      if (mounted.current) setPending(null);
    }
  };
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2 rounded-lg border border-border px-3">
        <SearchIcon className="size-4 shrink-0 text-foreground-subtle" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={intl.formatMessage({ id: "remote.history.search" })}
          placeholder={intl.formatMessage({ id: "remote.history.search" })}
          className="h-9 min-w-0 flex-1 bg-transparent text-ui-base outline-none"
        />
      </div>
      <div className="max-h-56 min-h-0 overflow-y-auto rounded-lg border border-border">
        {visible.map((row) => (
          <button
            key={row.key}
            type="button"
            data-testid={`remote-history-${row.key}`}
            disabled={pending !== null}
            onClick={() => {
              void open(row.key);
            }}
            className="flex w-full min-w-0 items-center gap-3 border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-surface disabled:opacity-50"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-ui-base font-medium" title={row.description}>
                {row.name}
              </span>
              <span
                className="block truncate text-ui-sm text-foreground-subtle"
                title={row.workspacePath}
              >
                {row.workspacePath}
              </span>
            </span>
            <span className="shrink-0 text-ui-sm text-foreground-subtle">
              {intl.formatMessage({
                id:
                  pending === row.key
                    ? "ssh.connecting"
                    : row.online
                      ? "remote.history.open"
                      : "remote.history.reconnect",
              })}
            </span>
          </button>
        ))}
        {visible.length === 0 ? (
          <p className="px-3 py-4 text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "remote.history.empty" })}
          </p>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-ui-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
