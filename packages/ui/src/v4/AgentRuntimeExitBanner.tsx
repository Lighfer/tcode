import { memo, useCallback, useEffect, useState } from "react";
import type { TCodeAgentRuntimeExitedEvent } from "@tcode/services";
import { resolveWorkspaceKey } from "@tcode/shared";
import { useServices } from "@/hooks/useServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

/**
 * 当前 workspace 的后台 runtime（app-server）最近一次意外退出。
 */
export function useAgentRuntimeExitNotice(target: {
  workspacePath: string;
  workspaceIdentity?: string;
}): { exit: TCodeAgentRuntimeExitedEvent | null; dismiss: () => void } {
  const { tcodeAgentService } = useServices();
  const [exit, setExit] = useState<TCodeAgentRuntimeExitedEvent | null>(null);
  const workspaceKey = resolveWorkspaceKey(target);
  useEffect(() => {
    setExit(null);
    const subscription = tcodeAgentService.onAgentRuntimeExited?.((event) => {
      if (event.workspaceKey === workspaceKey) setExit(event);
    });
    return () => subscription?.dispose();
  }, [workspaceKey, tcodeAgentService]);
  const dismiss = useCallback(() => setExit(null), []);
  return { exit, dismiss };
}

export interface AgentRuntimeExitBannerProps {
  exit: TCodeAgentRuntimeExitedEvent;
  onDismiss: () => void;
}

export const AgentRuntimeExitBanner = memo(function AgentRuntimeExitBanner({
  exit,
  onDismiss,
}: AgentRuntimeExitBannerProps) {
  const { intl } = useTCodeIntl();
  return (
    <div
      role="status"
      data-testid="agent-runtime-exit-banner"
      data-exit-cause={exit.cause ?? "unknown"}
      className="mb-3 flex w-full shrink-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-ui-base text-foreground backdrop-blur-md"
    >
      <p className="min-w-0 flex-1">
        {intl.formatMessage({
          id:
            exit.cause === "native_out_of_memory"
              ? "chat.runtimeExit.outOfMemory"
              : "chat.runtimeExit.generic",
        })}
      </p>
      <button
        type="button"
        className="shrink-0 rounded-md px-2 py-1 text-foreground-subtle hover:bg-hover"
        onClick={onDismiss}
      >
        {intl.formatMessage({ id: "chat.runtimeExit.dismiss" })}
      </button>
    </div>
  );
});
