import { useMemo, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import {
  GIT_BINARY_UNAVAILABLE_ERROR,
  MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR,
} from "@tcode/shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.js";
import { Button } from "@/components/ui/button.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { Spinner } from "@/components/ui/spinner.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { SettingsWorktreesTarget } from "@/lib/settingsNavigation.js";
import { formatBytes } from "@/resource-manager/resourceUsageView.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { useTabStore } from "@/store/TabStoreProvider.js";
import type {
  IManagedWorktreeInventoryService,
  ManagedWorktreeInventoryEntry,
} from "./contract.js";
import { useWorktreeInventory } from "./useWorktreeInventory.js";
import {
  projectWorktreeDevices,
  resolveInitialWorktreeDeviceKey,
  worktreeDeviceMatchesTarget,
  type WorktreeDevice,
} from "./worktreeDevices.js";
import {
  ALL_WORKTREE_PROJECTS,
  UNASSIGNED_WORKTREE_PROJECT,
  groupWorktreeEntries,
  sumWorktreeUsage,
} from "./worktreeInventoryGroups.js";
import { UnsupportedWorktreeDeviceNotice, WorktreeDeviceMenu } from "./WorktreesSettingsParts.js";
import { WorktreeInventoryRow } from "./WorktreeInventoryRow.js";
import {
  useWorktreeOpenActions,
  worktreeTitle,
  type WorktreeTaskTarget,
} from "./worktreeInventoryRowModel.js";

export interface WorktreesSettingsSectionProps {
  workspacePath?: string | null;
  workspaceIdentity?: string | null;
  /** 项目菜单 › Worktrees 的落点：预选设备与项目。 */
  initialTarget?: SettingsWorktreesTarget;
  onOpenTask?(target: WorktreeTaskTarget): void;
}

/** 确认删除时哪些条目必须显式携带 force：有未提交改动，或没有 git 可校验内容的残留目录。 */
export function shouldConfirmWorktreeRemovalForce(
  entry: Pick<ManagedWorktreeInventoryEntry, "dirty" | "state">,
): boolean {
  return (
    entry.dirty === true || entry.state === "source-missing" || entry.state === "removal-leftover"
  );
}

function WorktreeDeviceList({
  service,
  device,
  deviceMenu,
  initialProject,
  onOpenTask,
}: {
  service: IManagedWorktreeInventoryService;
  device: WorktreeDevice;
  deviceMenu: ReactNode;
  initialProject?: { id: string; name: string };
  onOpenTask?(target: WorktreeTaskTarget): void;
}) {
  const { intl } = useTCodeIntl();
  const msg = (id: string, values?: Record<string, string>) =>
    intl.formatMessage({ id: `git.managedWorktree.manage.${id}` }, values);
  const inventory = useWorktreeInventory(service);
  const openActions = useWorktreeOpenActions(device);
  const [projectFilter, setProjectFilter] = useState(initialProject?.id ?? ALL_WORKTREE_PROJECTS);
  const [confirming, setConfirming] = useState<ManagedWorktreeInventoryEntry | null>(null);
  const unassignedName = msg("unassigned");

  const entries = useMemo(() => inventory.entries ?? [], [inventory.entries]);
  const allGroups = useMemo(
    () => groupWorktreeEntries(entries, unassignedName),
    [entries, unassignedName],
  );
  const visibleGroups = allGroups.filter(
    (group) => projectFilter === ALL_WORKTREE_PROJECTS || group.key === projectFilter,
  );
  const visibleEntries = visibleGroups.flatMap((group) => group.entries);
  const total = sumWorktreeUsage(visibleEntries, inventory.usage);
  const filterKnown =
    projectFilter === ALL_WORKTREE_PROJECTS ||
    allGroups.some((group) => group.key === projectFilter);

  const formatCount = (count: number, bytes: number | null) => {
    const plural = count === 1 ? ".one" : "";
    return bytes === null
      ? msg(`summaryCount${plural}`, { count: String(count) })
      : msg(`summary${plural}`, { count: String(count), size: formatBytes(bytes) });
  };

  const confirmRemove = () => {
    const target = confirming;
    if (!target) return;
    setConfirming(null);
    // 只按本次确认框实际展示的丢弃警告发送 force，不把刷新后的状态当成用户确认。
    // 源仓库缺失或删除未完成的受管目录没有 git 可校验内容，按危险目录处理并要求显式确认。
    void inventory.remove(target, shouldConfirmWorktreeRemovalForce(target));
  };

  if (inventory.error === MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR) {
    return (
      <>
        <div className="flex min-w-0 flex-wrap items-center gap-3">{deviceMenu}</div>
        <UnsupportedWorktreeDeviceNotice />
      </>
    );
  }

  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {deviceMenu}
        {allGroups.length > 0 || initialProject ? (
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger
              data-testid="worktrees-project-filter"
              size="lg"
              className="w-full min-w-0 sm:w-48"
              aria-label={msg("projectFilter")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_WORKTREE_PROJECTS} data-testid="worktrees-project-filter-all">
                {msg("allProjects")}
              </SelectItem>
              {allGroups.map((group) => (
                <SelectItem
                  key={group.key}
                  value={group.key}
                  data-testid={`worktrees-project-filter-${group.key === UNASSIGNED_WORKTREE_PROJECT ? "unassigned" : group.key}`}
                >
                  {group.name}
                </SelectItem>
              ))}
              {!filterKnown && initialProject ? (
                <SelectItem value={initialProject.id}>{initialProject.name}</SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        ) : null}
        {inventory.entries !== null ? (
          <span
            data-testid="worktrees-summary"
            className="text-ui-sm tabular-nums text-foreground-subtle"
          >
            {formatCount(visibleEntries.length, total)}
          </span>
        ) : null}
        <ControlHintTooltip title={msg("refresh")}>
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            className="ml-auto"
            aria-label={msg("refresh")}
            data-testid="worktrees-refresh"
            disabled={inventory.loading}
            onClick={() => void inventory.refresh()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </Button>
        </ControlHintTooltip>
      </div>

      {inventory.error ? (
        <div
          role="alert"
          data-testid="managed-worktrees-error"
          className="flex min-w-0 flex-wrap items-center gap-3 text-ui-base text-destructive"
        >
          <span>{msg("loadFailed")}</span>
          <span className="min-w-0 break-all font-mono text-ui-sm text-foreground-subtle">
            {inventory.error === GIT_BINARY_UNAVAILABLE_ERROR
              ? intl.formatMessage({ id: "git.empty.gitUnavailableDescription" })
              : inventory.error}
          </span>
          <Button variant="outline" onClick={() => void inventory.reload()}>
            {intl.formatMessage({ id: "common.retry" })}
          </Button>
        </div>
      ) : null}

      {inventory.entries === null ? (
        inventory.loading ? (
          <div className="flex items-center gap-2 py-6 text-ui-base text-foreground-subtle">
            <Spinner />
            {intl.formatMessage({ id: "common.loading" })}
          </div>
        ) : null
      ) : visibleGroups.length === 0 ? (
        <div
          data-testid="managed-worktrees-empty"
          className="rounded-xl border border-dashed border-border px-4 py-3 text-ui-base text-foreground-subtle"
        >
          {msg(projectFilter === ALL_WORKTREE_PROJECTS ? "empty" : "emptyFiltered")}
        </div>
      ) : (
        visibleGroups.map((group) => {
          const groupTotal = sumWorktreeUsage(group.entries, inventory.usage);
          return (
            <section
              key={group.key}
              data-testid="managed-worktree-group"
              data-project-id={group.key === UNASSIGNED_WORKTREE_PROJECT ? "" : group.key}
              className="flex min-w-0 flex-col gap-2"
            >
              <div className="flex min-w-0 items-baseline justify-between gap-3 px-1">
                <h3 className="min-w-0 truncate text-ui-base font-medium text-foreground">
                  {group.name}
                </h3>
                <span className="shrink-0 text-ui-sm tabular-nums text-foreground-subtlest">
                  {formatCount(group.entries.length, groupTotal)}
                </span>
              </div>
              <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                {group.entries.map((entry) => (
                  <li key={entry.path} className="border-t border-border first:border-t-0">
                    <WorktreeInventoryRow
                      entry={entry}
                      usage={inventory.usage.get(entry.path)}
                      measured={inventory.usage.has(entry.path)}
                      removingLocally={inventory.localRemovals.has(entry.path)}
                      rowError={inventory.rowErrors.get(entry.path)}
                      openActions={openActions}
                      {...(onOpenTask ? { onOpenTask } : {})}
                      onDelete={() => setConfirming(entry)}
                      onPrune={async () => {
                        if (!entry.sourceRoot) return;
                        await service.pruneWorktrees({ sourceRoot: entry.sourceRoot });
                        await inventory.reload();
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}

      <AlertDialog open={Boolean(confirming)} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent data-testid="managed-worktree-delete-confirm">
          {confirming ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="break-words">
                  {msg("confirm.title", { name: worktreeTitle(intl, confirming) })}
                </AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <ul className="list-disc space-y-1 pl-5">
                    <li>{msg("confirm.directory")}</li>
                    <li>{msg("confirm.ignored")}</li>
                    {confirming.state === "source-missing" ? (
                      <li className="text-destructive">{msg("confirm.sourceMissing")}</li>
                    ) : confirming.state === "removal-leftover" ? (
                      <li data-testid="managed-worktree-leftover-notice">
                        {msg("confirm.removalLeftover")}
                      </li>
                    ) : confirming.dirty ? (
                      <li
                        className="text-destructive"
                        data-testid="managed-worktree-discard-warning"
                      >
                        {msg("confirm.discardChanges")}
                      </li>
                    ) : null}
                    {confirming.tasks.length > 0 ? <li>{msg("confirm.tasks")}</li> : null}
                    <li>{msg("confirm.background")}</li>
                  </ul>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel data-testid="managed-worktree-delete-cancel">
                  {intl.formatMessage({ id: "common.cancel" })}
                </AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  data-testid="managed-worktree-delete-confirm-action"
                  onClick={confirmRemove}
                >
                  {intl.formatMessage({ id: "common.delete" })}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** 设置 › Worktrees：按设备列出全部受管 worktree，不缓存跨刷新事实。 */
export function WorktreesSettingsSection({
  workspaceIdentity,
  initialTarget,
  onOpenTask,
}: WorktreesSettingsSectionProps) {
  const { intl } = useTCodeIntl();
  const services = useBaseWorkspaceServices();
  const sessionsById = useRemoteWorkspaceSessionStore((state) => state.sessionsById);
  const activeWorkspaceIdentity = useTabStore(
    (state) => state.activeWorkspaceIdentity ?? undefined,
  );
  const localInventory = services.managedWorktreeInventoryService;
  const localLabel = intl.formatMessage({ id: "archives.localDevice" });
  const devices = useMemo(
    () => projectWorktreeDevices({ localInventory, localLabel, sessions: sessionsById }),
    [localInventory, localLabel, sessionsById],
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const defaultKey = resolveInitialWorktreeDeviceKey({
    devices,
    activeWorkspaceIdentity: workspaceIdentity ?? activeWorkspaceIdentity,
    ...(initialTarget ? { initialTarget } : {}),
  });
  const activeKey =
    selectedKey && devices.some((device) => device.key === selectedKey) ? selectedKey : defaultKey;
  const activeDevice = devices.find((device) => device.key === activeKey) ?? devices[0];
  if (!activeDevice) {
    return null;
  }
  const deviceMenu = (
    <WorktreeDeviceMenu devices={devices} selectedKey={activeKey} onSelect={setSelectedKey} />
  );
  const initialProject =
    initialTarget && worktreeDeviceMatchesTarget(activeDevice, initialTarget)
      ? { id: initialTarget.projectId, name: initialTarget.projectName }
      : undefined;

  return (
    <div className="space-y-6" data-testid="worktrees-settings-section">
      {activeDevice.inventory ? (
        <WorktreeDeviceList
          key={activeDevice.key}
          service={activeDevice.inventory}
          device={activeDevice}
          deviceMenu={deviceMenu}
          {...(initialProject ? { initialProject } : {})}
          {...(onOpenTask ? { onOpenTask } : {})}
        />
      ) : (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-3">{deviceMenu}</div>
          <UnsupportedWorktreeDeviceNotice />
        </>
      )}
    </div>
  );
}
