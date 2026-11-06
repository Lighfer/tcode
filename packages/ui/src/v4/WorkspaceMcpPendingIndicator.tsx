import { memo, useState, useSyncExternalStore } from "react";
import type { WorkspaceMcpAdmissionSnapshotState } from "@tcode/shared/tcode-protocol-v4";
import { Cable } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { getWorkspaceKey } from "@/lib/workspaceKey.js";
import { setPendingSettingsPluginIntent } from "@/lib/settingsNavigation.js";
import { useOptionalTabStore } from "@/store/TabStoreProvider.js";

// 已读/忽略仅是 Renderer 展示记录；同会话多 pane 订阅同一记录，不改变后端准入。
const reminders = new Map<string, "read" | "dismissed">();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function mark(key: string, value: "read" | "dismissed") {
  reminders.set(key, value);
  listeners.forEach((listener) => listener());
}

/** 仅消费声明待审事实；审核导航沿既有工作区设置入口，不能代替授权。 */
export const WorkspaceMcpPendingIndicator = memo(function WorkspaceMcpPendingIndicator({
  sessionId,
  workspacePath,
  workspaceIdentity,
  admission,
}: {
  sessionId: string;
  workspacePath: string;
  workspaceIdentity?: string;
  admission: WorkspaceMcpAdmissionSnapshotState;
}) {
  const { intl } = useTCodeIntl();
  const openSettingsTab = useOptionalTabStore((state) => state.openSettingsTab);
  const [open, setOpen] = useState(false);
  const workspaceKey = getWorkspaceKey(workspacePath, workspaceIdentity);
  const reminderKey = JSON.stringify(["mcp", workspaceKey, sessionId, admission.bundleDigest]);
  const reminder = useSyncExternalStore(subscribe, () => reminders.get(reminderKey));
  if (
    admission.pendingCount <= 0 ||
    (admission.workspaceIdentity && admission.workspaceIdentity !== workspaceKey) ||
    reminder === "dismissed"
  )
    return null;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) mark(reminderKey, "read");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-md"
          className="relative text-foreground-subtle"
          data-testid="v4-workspace-mcp-pending-trigger"
          aria-label={intl.formatMessage({ id: "chat.workspaceMcpPending.label" })}
          aria-description={intl.formatMessage(
            { id: "chat.workspaceMcpPending.message" },
            { count: admission.pendingCount },
          )}
        >
          <Cable className="size-4" aria-hidden="true" />
          {!reminder ? (
            <span
              data-testid="v4-workspace-mcp-pending-unread"
              aria-hidden="true"
              className="pointer-events-none absolute right-0.5 top-0.5 size-1.5 rounded-full bg-brand"
            />
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        collisionPadding={12}
        className="w-80 max-w-[calc(100vw-24px)] gap-3 border-popover-border p-3"
      >
        <p className="text-ui-sm text-foreground">
          {intl.formatMessage(
            { id: "chat.workspaceMcpPending.message" },
            { count: admission.pendingCount },
          )}
        </p>
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              mark(reminderKey, "dismissed");
            }}
          >
            {intl.formatMessage({ id: "chat.workspaceMcpPending.dismiss" })}
          </Button>
          <Button
            type="button"
            disabled={!openSettingsTab}
            onClick={() => {
              setOpen(false);
              setPendingSettingsPluginIntent("mcps", { scopeKey: workspaceKey });
              openSettingsTab?.();
            }}
          >
            {intl.formatMessage({ id: "chat.workspaceMcpPending.review" })}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
});
