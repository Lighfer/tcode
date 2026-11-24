import type { TCodeTaskMeta } from "@tcode/shared";
import { cn } from "@/components/lib/utils.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { formatRemoteWorkspaceHeaderHostLabel } from "@/lib/remoteWorkspaceHistory.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
import { useOptionalTabStore } from "@/store/TabStoreProvider.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";

/** 悬停卡片的远端设备标签：从现有远端连接与标签页投影读取设备名称，不新增请求。 */
export function RemoteTaskDeviceLabel({
  task,
  remoteSessionId,
  className,
}: {
  task: Pick<TCodeTaskMeta, "workspacePath" | "workspaceIdentity">;
  remoteSessionId?: string;
  className?: string;
}) {
  const { intl } = useTCodeIntl();
  const identity = task.workspaceIdentity?.trim() || "";
  const session = useRemoteWorkspaceSessionStore((state) => {
    const resolvedId =
      remoteSessionId ??
      (identity ? state.sessionIdByWorkspaceIdentity[identity] : undefined) ??
      state.sessionIdByWorkspacePath[task.workspacePath];
    return resolvedId ? state.sessionsById[resolvedId] : undefined;
  });
  const tabTarget = useOptionalTabStore((state) => {
    const tab = state.tabs.find(
      (item) =>
        isWorkspaceTab(item) &&
        ((identity && item.workspaceIdentity?.trim() === identity) ||
          (!identity && item.workspacePath === task.workspacePath)),
    );
    return tab && isWorkspaceTab(tab) ? tab.remoteTarget : undefined;
  });
  const target = session?.target ?? tabTarget;
  const label = target ? formatRemoteWorkspaceHeaderHostLabel(target) : null;
  if (!label) {
    return null;
  }
  const connected = Boolean(session);
  const statusId = connected ? null : "remote.disconnected";

  return (
    <span
      data-task-source-label="true"
      className={cn(
        "inline-flex h-5 min-w-0 max-w-44 shrink-0 items-center gap-1 rounded-md bg-surface px-2 text-ui-xs font-normal text-foreground-subtle",
        className,
      )}
    >
      <span className="truncate">{label}</span>
      {statusId ? <span className="truncate">{intl.formatMessage({ id: statusId })}</span> : null}
    </span>
  );
}
