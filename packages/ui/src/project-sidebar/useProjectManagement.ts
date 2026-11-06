import { useCallback, useMemo, useRef, useState } from "react";
import type { RemoteWorkspaceSessionEntry } from "@tcode/shared";
import type { VirtualProject, ProjectRemoteEntryActions } from "./contract.js";
import type { ProjectManagementRow } from "./project-management-view.js";
import { formatCountMessage } from "./project-management-view.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { getRemoteWorkspaceSessionEntries } from "@/lib/remoteWorkspaceHistory.js";
import { toast, updateToast, dismissToast } from "@/components/ui/toast.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { formatBytes } from "@/resource-manager/resourceUsageView.js";
import { logger } from "@/logger.js";

export interface ProjectManagementFailure {
  kind: "remove" | "undo" | "restore" | "purge";
  count: number;
  name: string;
  reason: string;
  retry(): Promise<void>;
}
export interface ProjectDataTotals {
  projects: number;
  sessions: number;
  sessionBytes: number;
  checkpointBytes: number;
  memoryBytes: number;
  totalBytes: number;
}
export interface ProjectRemovalOptions {
  deleteData?: { totalBytes?: number };
}
/** 只有本机容器可永久清理，远端始终只移除本机入口。 */
export const isProjectDataCandidate = (row: ProjectManagementRow) =>
  row.removal === "delete" && row.sourceKey === "local";
interface RemovedProject {
  row: ProjectManagementRow;
  entries?: RemoteWorkspaceSessionEntry[];
}

/** 设置表单仅持有选择/在途批次和错误，项目事实始终读取根层Provider；所有批次按用户发起顺序串行。 */
export function useProjectManagement(remoteEntryActions?: ProjectRemoteEntryActions) {
  const directory = useProjectDirectory();
  if (!directory) throw new Error("项目目录Provider不可用");
  const { settings } = useSettings();
  const { intl } = useTCodeIntl();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ProjectManagementFailure | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve()),
    pending = useRef(0);
  const latest = useRef({ directory, remoteEntryActions, intl });
  latest.current = { directory, remoteEntryActions, intl };
  const snapshots = directory.snapshots;
  const tree = useMemo(
    () => ({
      projects: snapshots.flatMap((snapshot) =>
        snapshot.tree.projects.map((project) => ({ ...project, hostId: snapshot.source.key })),
      ),
      tasks: snapshots.flatMap((snapshot) =>
        snapshot.tree.tasks.map((task) => ({ ...task, hostId: snapshot.source.key })),
      ),
    }),
    [snapshots],
  );
  const remoteEntries = useMemo(
    () => (settings ? getRemoteWorkspaceSessionEntries(settings) : undefined),
    [settings],
  );
  const format = (cause: unknown) => {
    const reason = cause instanceof Error ? cause.message : String(cause);
    const ids: Record<string, string> = {
      "session-data.operation-running": "projectManagement.data.operationRunning",
      "session-data.memory-running": "projectManagement.data.memoryRunning",
      "project.data-session-running": "projectManagement.data.sessionRunning",
      "project.data-session-referenced": "projectManagement.data.sessionReferenced",
      "project.data-unavailable": "projectManagement.data.unavailable",
      "project.data-delete-failed": "projectManagement.data.deleteFailed",
    };
    return ids[reason] ? intl.formatMessage({ id: ids[reason] }) : reason;
  };
  const exclusive = (body: () => Promise<void>) => {
    pending.current++;
    setBusy(true);
    const run = queue.current.then(async () => {
      setFailure(null);
      try {
        await body();
      } finally {
        try {
          await latest.current.directory.refresh();
        } catch (error) {
          logger.warn("[ProjectManagement] 项目刷新失败", { error });
        }
        if (--pending.current === 0) setBusy(false);
      }
    });
    queue.current = run.catch((error) =>
      logger.warn("[ProjectManagement] 项目批次失败", { error }),
    );
    return run;
  };
  const fail = (
    kind: ProjectManagementFailure["kind"],
    failed: { row: ProjectManagementRow; cause: unknown }[],
    retry: () => Promise<void>,
  ) => {
    if (failed.length)
      setFailure({
        kind,
        count: failed.length,
        name: failed[0]!.row.project.name,
        reason: format(failed[0]!.cause),
        retry,
      });
  };
  const measureData = useCallback(
    async (rows: readonly ProjectManagementRow[]): Promise<ProjectDataTotals | null> => {
      const ids = rows.filter(isProjectDataCandidate).map((row) => row.project.id);
      if (!ids.length) return null;
      const service = latest.current.directory.snapshots.find(
        (snapshot) => snapshot.source.key === "local",
      )?.source.services.projectService;
      if (!service) return null;
      try {
        const measured = await service.projectData({ operation: "measure", projectIds: ids });
        if (measured.operation !== "measure") throw new Error("project.data-result-mismatch");
        const { projects } = measured;
        const totals = {
          projects: ids.length,
          sessions: 0,
          sessionBytes: 0,
          checkpointBytes: 0,
          memoryBytes: 0,
          totalBytes: 0,
        };
        for (const project of projects) {
          totals.sessions += project.sessions;
          totals.sessionBytes += project.sessionBytes;
          totals.checkpointBytes += project.checkpointBytes;
          totals.memoryBytes += project.memoryBytes;
        }
        totals.totalBytes = totals.sessionBytes + totals.checkpointBytes + totals.memoryBytes;
        return totals;
      } catch (error) {
        logger.warn("[ProjectManagement] 测量项目数据失败", { error });
        toast(latest.current.intl.formatMessage({ id: "projectManagement.data.unavailable" }));
        return null;
      }
    },
    [],
  );
  const purgeRows = async (rows: readonly ProjectManagementRow[], totalBytes?: number) => {
    const failed: { row: ProjectManagementRow; cause: unknown }[] = [];
    let freed = 0,
      done = 0;
    const progress = () => ({
      value: totalBytes ? Math.min(1, freed / totalBytes) : done / Math.max(1, rows.length),
      label: totalBytes ? `${formatBytes(freed)} / ${formatBytes(totalBytes)}` : formatBytes(freed),
      tone: "destructive" as const,
    });
    const id = toast(formatCountMessage(intl, "projectManagement.data.progress", rows.length), {
      position: "bottom-center",
      variant: "info",
      durationMs: 0,
      dedupeKey: "project-management-data-progress",
      progress: progress(),
    });
    try {
      for (const row of rows) {
        try {
          const source = latest.current.directory.snapshots.find(
            (snapshot) => snapshot.source.key === row.sourceKey,
          );
          if (!source?.online || source.error || !source.source.services.projectService)
            throw new Error("project.host-offline");
          const purged = await source.source.services.projectService.projectData({
            operation: "purge",
            projectId: row.project.id,
          });
          if (purged.operation !== "purge") throw new Error("project.data-result-mismatch");
          const { result } = purged;
          freed += result.freedBytes;
          if (result.runningSessions) throw new Error("project.data-session-running");
          if (result.referencedSessions) throw new Error("project.data-session-referenced");
          if (result.failures?.length) throw new Error(result.failures[0]!.code);
          if (result.failed) throw new Error("project.data-delete-failed");
        } catch (cause) {
          failed.push({ row, cause });
        }
        done++;
        updateToast(id, { progress: progress() });
      }
    } finally {
      dismissToast(id);
    }
    return { failed, freed };
  };
  const remove = (rows: readonly ProjectManagementRow[], options: ProjectRemovalOptions = {}) =>
    exclusive(async () => {
      const candidates = [...new Map(rows.map((row) => [row.key, row])).values()];
      const removed: RemovedProject[] = [],
        failed: { row: ProjectManagementRow; cause: unknown }[] = [],
        toPurge: ProjectManagementRow[] = [];
      for (const row of candidates) {
        try {
          const snapshot = latest.current.directory.snapshots.find(
            (item) => item.source.key === row.sourceKey,
          );
          const project = snapshot?.tree.projects.find((item) => item.id === row.project.id);
          if (row.removal === "delete") {
            if (!snapshot?.online || snapshot.error || !snapshot.source.services.projectService)
              throw new Error("project.host-offline");
            if (!project) continue;
            if (!project.deleted) {
              await snapshot.source.services.projectService.deleteProject(project.id);
              removed.push({ row });
            }
            if (options.deleteData) toPurge.push(row);
          } else if (row.removal === "entry" && row.entryId) {
            if (!latest.current.remoteEntryActions) throw new Error("project.entry-unavailable");
            const entries = await latest.current.remoteEntryActions.remove([row.entryId]);
            if (entries.length) removed.push({ row, entries });
          }
        } catch (cause) {
          failed.push({ row, cause });
        }
      }
      let freed = 0;
      if (toPurge.length) {
        const result = await purgeRows(toPurge, options.deleteData?.totalBytes);
        freed = result.freed;
        failed.push(...result.failed);
      }
      fail(options.deleteData ? "purge" : "remove", failed, () =>
        remove(
          failed.map((item) => item.row),
          options,
        ),
      );
      if (removed.length || freed)
        toast(
          options.deleteData
            ? formatCountMessage(intl, "projectManagement.data.deletedToast", removed.length, {
                size: formatBytes(freed),
              })
            : formatCountMessage(intl, "projectManagement.removedToast", removed.length),
          {
            position: "bottom-center",
            dedupeKey: "project-management-result",
            dismissible: true,
            ...(options.deleteData
              ? {}
              : {
                  actionLabel: intl.formatMessage({ id: "projectManagement.undo" }),
                  onAction: () => void undo(removed),
                }),
          },
        );
    });
  const undo = (removed: readonly RemovedProject[]) =>
    exclusive(async () => {
      const failed: { row: ProjectManagementRow; cause: unknown }[] = [];
      for (const item of removed)
        try {
          if (item.row.removal === "delete") {
            const source = latest.current.directory.snapshots.find(
              (snapshot) => snapshot.source.key === "local",
            );
            if (!source?.source.services.projectService)
              throw new Error("project.service-unavailable");
            await source.source.services.projectService.restoreProject(item.row.project.id);
          } else if (item.entries) {
            if (!latest.current.remoteEntryActions) throw new Error("project.entry-unavailable");
            await latest.current.remoteEntryActions.restore(item.entries);
          }
        } catch (cause) {
          failed.push({ row: item.row, cause });
        }
      fail("undo", failed, () =>
        undo(removed.filter((item) => failed.some((entry) => entry.row.key === item.row.key))),
      );
    });
  const restore = (project: VirtualProject) =>
    exclusive(async () => {
      try {
        const service = latest.current.directory.snapshots.find(
          (snapshot) => snapshot.source.key === "local",
        )?.source.services.projectService;
        if (!service) throw new Error("project.service-unavailable");
        await service.restoreProject(project.id);
        toast(formatCountMessage(intl, "projectManagement.restoredToast", 1));
      } catch (cause) {
        setFailure({
          kind: "restore",
          count: 1,
          name: project.name,
          reason: format(cause),
          retry: () => restore(project),
        });
      }
    });
  return {
    snapshots,
    tree,
    remoteEntries,
    busy,
    failure,
    measureData,
    remove,
    restore,
    dismissFailure: () => setFailure(null),
    refresh: directory.refresh,
    loading:
      !snapshots.length ||
      snapshots.every((snapshot) => snapshot.loading && !snapshot.tree.projects.length),
    error: snapshots.some((snapshot) => snapshot.error),
  };
}
