import {
  buildRemoteWorkspaceIdentity,
  getRemoteWorkspaceHostIdentity,
  type RemoteTarget,
} from "@tcode/shared";
import type { SettingsWorktreesTarget } from "@/lib/settingsNavigation.js";
import {
  formatRemoteWorkspaceHeaderHostLabel,
  formatRemoteWorkspaceTargetSubtitle,
} from "@/lib/remoteWorkspaceHistory.js";
import type { RemoteWorkspaceSession } from "@/store/remoteWorkspaceSessionStore.js";
import type { IManagedWorktreeInventoryService } from "./contract.js";

export const LOCAL_WORKTREE_DEVICE_KEY = "local";

export type WorktreeDevice =
  | {
      key: typeof LOCAL_WORKTREE_DEVICE_KEY;
      kind: "local";
      label: string;
      inventory?: IManagedWorktreeInventoryService;
    }
  | {
      key: string;
      kind: "remote";
      label: string;
      subtitle: string;
      target: RemoteTarget;
      inventory?: IManagedWorktreeInventoryService;
    };

/** 远端设备的稳定键，与服务/router 的共享 host 身份规则保持一致。 */
export function worktreeDeviceKeyForTarget(target: RemoteTarget): string {
  const key = getRemoteWorkspaceHostIdentity(buildRemoteWorkspaceIdentity("/", target));
  if (!key) {
    throw new Error(`无法从远端目标构造 worktree 设备键: kind=${target.kind}`);
  }
  return key;
}

/**
 * 聚合设置页设备列表：本机固定来自 base services，远端从现有远程连接会话按目标去重。
 * 同一设备存在多个会话时优先保留带有 inventory 服务的会话。
 */
export function projectWorktreeDevices(params: {
  localInventory?: IManagedWorktreeInventoryService;
  localLabel: string;
  sessions: Readonly<Record<string, RemoteWorkspaceSession>>;
}): WorktreeDevice[] {
  const local: WorktreeDevice = {
    key: LOCAL_WORKTREE_DEVICE_KEY,
    kind: "local",
    label: params.localLabel,
    ...(params.localInventory ? { inventory: params.localInventory } : {}),
  };
  const remoteByKey = new Map<string, Extract<WorktreeDevice, { kind: "remote" }>>();
  for (const session of Object.values(params.sessions)) {
    const target = session.target;
    if (!target) {
      continue;
    }
    const key = worktreeDeviceKeyForTarget(target);
    const inventory = session.services.managedWorktreeInventoryService;
    const existing = remoteByKey.get(key);
    if (existing) {
      if (!existing.inventory && inventory) {
        existing.inventory = inventory;
      }
      continue;
    }
    remoteByKey.set(key, {
      key,
      kind: "remote",
      label: formatRemoteWorkspaceHeaderHostLabel(target),
      subtitle: formatRemoteWorkspaceTargetSubtitle(target),
      target,
      ...(inventory ? { inventory } : {}),
    });
  }
  return [local, ...remoteByKey.values()];
}

function worktreeDeviceMatchesSettingsTarget(
  device: WorktreeDevice,
  target: SettingsWorktreesTarget,
): boolean {
  const workspaceIdentity = target.workspaceIdentity?.trim();
  if (workspaceIdentity) {
    const hostIdentity = getRemoteWorkspaceHostIdentity(workspaceIdentity);
    return Boolean(hostIdentity) && device.kind === "remote" && device.key === hostIdentity;
  }
  const sourceServerId = target.sourceServerId?.trim();
  if (!sourceServerId) {
    return device.kind === "local";
  }
  if (device.kind !== "remote") {
    return false;
  }
  const legacyPrefix = `remote:server:${sourceServerId}`;
  return (
    device.key === sourceServerId ||
    device.key === legacyPrefix ||
    device.key.startsWith(`${legacyPrefix}:`)
  );
}

export function worktreeDeviceMatchesTarget(
  device: WorktreeDevice,
  target: SettingsWorktreesTarget | undefined,
): boolean {
  return target ? worktreeDeviceMatchesSettingsTarget(device, target) : false;
}

/** 默认设备：项目菜单落点优先，其次当前活动 workspace 的设备，最后回退本机。 */
export function resolveInitialWorktreeDeviceKey(params: {
  devices: readonly WorktreeDevice[];
  activeWorkspaceIdentity?: string | null;
  initialTarget?: SettingsWorktreesTarget;
}): string {
  if (params.initialTarget) {
    const matched = params.devices.find((device) =>
      worktreeDeviceMatchesSettingsTarget(device, params.initialTarget!),
    );
    if (matched) {
      return matched.key;
    }
  }
  const identity = params.activeWorkspaceIdentity?.trim();
  const hostIdentity = identity ? getRemoteWorkspaceHostIdentity(identity) : null;
  if (hostIdentity && params.devices.some((device) => device.key === hostIdentity)) {
    return hostIdentity;
  }
  return params.devices[0]?.key ?? LOCAL_WORKTREE_DEVICE_KEY;
}
