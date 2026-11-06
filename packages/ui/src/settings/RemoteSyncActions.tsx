import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { ChevronDown, UploadCloud } from "lucide-react";
import type { RemoteTarget } from "@tcode/shared";
import type {
  IMcpSyncService,
  IPluginSyncService,
  ISkillSyncService,
  ITCodeAgentService,
} from "@tcode/services";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { RemoteMcpSyncDialog } from "@/settings/RemoteMcpSyncDialog.js";
import { RemotePluginSyncDialog } from "@/settings/RemotePluginSyncDialog.js";
import { RemoteSkillSyncDialog } from "@/settings/RemoteSkillSyncDialog.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { DataSyncDialog } from "@/data-sync/index.js";
import { getRemoteWorkspaceHostIdentity } from "@tcode/shared";
import {
  formatRemoteWorkspaceTargetSubtitle,
  formatRemoteWorkspaceHeaderHostLabel,
} from "@/lib/remoteWorkspaceHistory.js";
import { logger } from "@/logger.js";

type RemoteSyncClientMode = "desktop-continuous" | "web-remote-replayable";
export {
  runRemoteSyncPreflightWithTimeout,
  isRemoteSyncPreflightTimeoutError,
} from "@/lib/remoteSyncPreflight.js";

export function shouldShowRemoteSyncActions(params: {
  remoteSessionId?: string | null;
  remoteTarget?: RemoteTarget | null;
  clientMode?: RemoteSyncClientMode;
  hasLocalSourceService?: boolean;
}): boolean {
  if (params.clientMode === "web-remote-replayable") {
    return false;
  }
  if (params.hasLocalSourceService === false) {
    return false;
  }
  return Boolean(params.remoteSessionId?.trim() && params.remoteTarget);
}

export function shouldStartRemoteSyncOperation(params: {
  inFlight: boolean;
  selectedCount: number;
}): boolean {
  return !params.inFlight && params.selectedCount > 0;
}

export function useRemoteSyncDialogIntent(params: { rpcReady: boolean; targetKey: string }): {
  open: boolean;
  setOpen: (open: boolean) => void;
} {
  const [openedTargetKey, setOpenedTargetKey] = useState<string | null>(null);
  const open =
    params.rpcReady && params.targetKey.length > 0 && openedTargetKey === params.targetKey;

  useEffect(() => {
    // 弹窗 open 曾只绑定 PluginList 组件生命周期，远端断连或切换目标时
    // Dialog 虽被卸载，用户意图仍会残留并在重连后自动恢复。
    setOpenedTargetKey(null);
  }, [params.targetKey]);
  useEffect(() => {
    if (!params.rpcReady) {
      setOpenedTargetKey(null);
    }
  }, [params.rpcReady]);

  const setOpen = useCallback(
    (nextOpen: boolean) => {
      setOpenedTargetKey(
        nextOpen && params.rpcReady && params.targetKey.length > 0 ? params.targetKey : null,
      );
    },
    [params.rpcReady, params.targetKey],
  );

  return { open, setOpen };
}

export function RemoteSyncMenuItems({
  canSyncSkills,
  canSyncMcp,
  canSyncPlugins = false,
  onOpenSkillSync,
  onOpenMcpSync,
  onOpenPluginSync,
  stopMouseDownPropagation = false,
  mcpDisabled = false,
}: {
  canSyncSkills: boolean;
  canSyncMcp: boolean;
  canSyncPlugins?: boolean;
  onOpenSkillSync: () => void;
  onOpenMcpSync: () => void;
  onOpenPluginSync?: () => void;
  stopMouseDownPropagation?: boolean;
  mcpDisabled?: boolean;
}) {
  const { intl } = useTCodeIntl();
  const handleMouseDown = stopMouseDownPropagation
    ? (event: MouseEvent) => {
        event.stopPropagation();
      }
    : undefined;

  return (
    <>
      {canSyncSkills ? (
        <DropdownMenuItem onMouseDown={handleMouseDown} onSelect={onOpenSkillSync}>
          <UploadCloud className="size-3.5" />
          {intl.formatMessage({ id: "settings.skills.remoteSync.open" })}
        </DropdownMenuItem>
      ) : null}
      {canSyncMcp ? (
        <DropdownMenuItem
          disabled={mcpDisabled}
          onMouseDown={handleMouseDown}
          onSelect={onOpenMcpSync}
        >
          <UploadCloud className="size-3.5" />
          {intl.formatMessage({ id: "settings.mcp.remoteSync.open" })}
        </DropdownMenuItem>
      ) : null}
      {canSyncPlugins ? (
        <DropdownMenuItem onMouseDown={handleMouseDown} onSelect={onOpenPluginSync}>
          <UploadCloud className="size-3.5" />
          {intl.formatMessage({ id: "settings.plugins.remoteSync.open" })}
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

export function RemoteSyncDropdownButton({
  canSyncSkills,
  canSyncMcp,
  canSyncPlugins = false,
  mcpDisabled = false,
  onOpenSkillSync,
  onOpenMcpSync,
  onOpenPluginSync,
}: {
  canSyncSkills: boolean;
  canSyncMcp: boolean;
  canSyncPlugins?: boolean;
  mcpDisabled?: boolean;
  onOpenSkillSync: () => void;
  onOpenMcpSync: () => void;
  onOpenPluginSync?: () => void;
}) {
  const { intl } = useTCodeIntl();

  if (!canSyncSkills && !canSyncMcp && !canSyncPlugins) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="secondary" size="sm" className="gap-1">
          <UploadCloud className="size-3.5" aria-hidden="true" />
          {intl.formatMessage({ id: "settings.remoteSync.open" })}
          <ChevronDown className="size-3.5 text-foreground-subtle" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <RemoteSyncMenuItems
          canSyncSkills={canSyncSkills}
          canSyncMcp={canSyncMcp}
          canSyncPlugins={canSyncPlugins}
          mcpDisabled={mcpDisabled}
          onOpenSkillSync={onOpenSkillSync}
          onOpenMcpSync={onOpenMcpSync}
          onOpenPluginSync={onOpenPluginSync}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RemoteSyncDialogs({
  canSyncSkills,
  canSyncMcp,
  canSyncPlugins = false,
  skillOpen,
  mcpOpen,
  pluginOpen = false,
  onSkillOpenChange,
  onMcpOpenChange,
  onPluginOpenChange,
  localSkillSyncService,
  remoteSkillSyncService,
  localMcpSyncService,
  remoteMcpSyncService,
  localPluginSyncService,
  remotePluginSyncService,
  localTCodeAgentService,
  remoteTCodeAgentService,
  remoteTarget,
  skillWorkspacePath,
  mcpWorkspacePath,
  pluginWorkspacePath,
  pluginLocalWorkspacePath,
  mcpLocalWorkspacePath,
  workspaceIdentity,
  remoteSessionId,
  onSkillsSynced,
  onMcpSynced,
  onPluginsSynced,
}: {
  canSyncSkills: boolean;
  canSyncMcp: boolean;
  canSyncPlugins?: boolean;
  skillOpen: boolean;
  mcpOpen: boolean;
  pluginOpen?: boolean;
  onSkillOpenChange: (open: boolean) => void;
  onMcpOpenChange: (open: boolean) => void;
  onPluginOpenChange?: (open: boolean) => void;
  localSkillSyncService?: ISkillSyncService | null;
  remoteSkillSyncService?: ISkillSyncService | null;
  localMcpSyncService?: IMcpSyncService | null;
  remoteMcpSyncService?: IMcpSyncService | null;
  localPluginSyncService?: IPluginSyncService | null;
  remotePluginSyncService?: IPluginSyncService | null;
  localTCodeAgentService?: ITCodeAgentService | null;
  remoteTCodeAgentService?: ITCodeAgentService | null;
  remoteTarget?: RemoteTarget | null;
  skillWorkspacePath: string;
  mcpWorkspacePath: string;
  pluginWorkspacePath?: string;
  pluginLocalWorkspacePath?: string;
  mcpLocalWorkspacePath?: string;
  workspaceIdentity?: string;
  /** 已连接工作区的真实路由；目录选择向导尚无逻辑会话时继续使用原三类入口。 */
  remoteSessionId?: string | null;
  onSkillsSynced: () => Promise<void> | void;
  onMcpSynced: () => Promise<void> | void;
  onPluginsSynced?: () => Promise<void> | void;
}) {
  const baseServices = useBaseWorkspaceServices();
  const remoteSession = useRemoteWorkspaceSessionStore((state) =>
    remoteSessionId ? state.sessionsById[remoteSessionId] : undefined,
  );
  if (
    remoteSessionId &&
    remoteTarget &&
    baseServices.userConfigSyncService &&
    remoteSession?.services.userConfigSyncService &&
    (skillOpen || mcpOpen || pluginOpen)
  ) {
    const hostIdentity = workspaceIdentity
      ? getRemoteWorkspaceHostIdentity(workspaceIdentity)
      : null;
    return (
      <DataSyncDialog
        open
        device={{
          remoteSessionId,
          hostIdentity: hostIdentity ?? undefined,
          name: formatRemoteWorkspaceHeaderHostLabel(remoteTarget),
          description: formatRemoteWorkspaceTargetSubtitle(remoteTarget),
          remoteKind: remoteTarget.kind,
        }}
        initialCategory={skillOpen ? "skills" : mcpOpen ? "mcp" : "plugins"}
        online
        sourceServices={baseServices}
        targetServices={remoteSession.services}
        workspace={
          mcpLocalWorkspacePath && mcpWorkspacePath
            ? { sourceWorkspacePath: mcpLocalWorkspacePath, targetWorkspacePath: mcpWorkspacePath }
            : undefined
        }
        onOpenChange={(open) => {
          onSkillOpenChange(open && skillOpen);
          onMcpOpenChange(open && mcpOpen);
          onPluginOpenChange?.(open && pluginOpen);
        }}
        onPushFinished={async (result) => {
          if (!hostIdentity || !baseServices.deviceSyncStateService) return;
          try {
            await baseServices.deviceSyncStateService.recordDeviceSyncResult({
              hostIdentity,
              result,
            });
          } catch (cause) {
            logger.warn("[DataSync] 保存同步结果失败", {
              error: cause instanceof Error ? cause.message : String(cause),
            });
          }
        }}
      />
    );
  }
  const skillDialogProps =
    canSyncSkills && skillOpen && remoteTarget && localSkillSyncService && remoteSkillSyncService
      ? {
          localSkillSyncService,
          remoteSkillSyncService,
          remoteTarget,
        }
      : null;
  const mcpDialogProps =
    canSyncMcp && mcpOpen && remoteTarget && localMcpSyncService && remoteMcpSyncService
      ? {
          localMcpSyncService,
          remoteMcpSyncService,
          remoteTarget,
        }
      : null;
  const pluginDialogProps =
    canSyncPlugins &&
    pluginOpen &&
    remoteTarget &&
    localPluginSyncService &&
    remotePluginSyncService
      ? {
          localPluginSyncService,
          remotePluginSyncService,
          remoteTarget,
        }
      : null;

  return (
    <>
      {skillDialogProps ? (
        <RemoteSkillSyncDialog
          open={skillOpen}
          onOpenChange={onSkillOpenChange}
          localSkillSyncService={skillDialogProps.localSkillSyncService}
          remoteSkillSyncService={skillDialogProps.remoteSkillSyncService}
          remoteTarget={skillDialogProps.remoteTarget}
          workspacePath={skillWorkspacePath}
          workspaceIdentity={workspaceIdentity}
          onSynced={onSkillsSynced}
        />
      ) : null}
      {mcpDialogProps ? (
        <RemoteMcpSyncDialog
          open={mcpOpen}
          onOpenChange={onMcpOpenChange}
          localMcpSyncService={mcpDialogProps.localMcpSyncService}
          remoteMcpSyncService={mcpDialogProps.remoteMcpSyncService}
          remoteTarget={mcpDialogProps.remoteTarget}
          workspacePath={mcpWorkspacePath}
          localWorkspacePath={mcpLocalWorkspacePath}
          onSynced={onMcpSynced}
        />
      ) : null}
      {pluginDialogProps ? (
        <RemotePluginSyncDialog
          open={pluginOpen}
          onOpenChange={onPluginOpenChange ?? (() => {})}
          localPluginSyncService={pluginDialogProps.localPluginSyncService}
          remotePluginSyncService={pluginDialogProps.remotePluginSyncService}
          localTCodeAgentService={localTCodeAgentService}
          remoteTCodeAgentService={remoteTCodeAgentService}
          remoteTarget={pluginDialogProps.remoteTarget}
          localWorkspacePath={pluginLocalWorkspacePath}
          workspacePath={pluginWorkspacePath ?? mcpWorkspacePath}
          workspaceIdentity={workspaceIdentity}
          onSynced={onPluginsSynced ?? (() => {})}
        />
      ) : null}
    </>
  );
}
