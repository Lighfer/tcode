import { createUuid } from "@tcode/shared";
import type { ITCodeTaskService } from "@tcode/services";
import type {
  V4SessionDeletionPreview,
  V4SessionDeletionResult,
} from "@tcode/shared/tcode-protocol-v4";
import { buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { logger } from "@/logger.js";
import { clearBrowserRecentVisitsForTask } from "@/store/browserRecentVisitsStore.js";
import type { ConfirmDialogRequest } from "@/store/confirmDialogStore.js";

export interface ArchivedTaskDeletionTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}

export interface ArchivedTaskDeletionWorkspace {
  workspacePath: string;
  workspaceIdentity?: string;
  label: string;
  service?: Pick<ITCodeTaskService, "listArchivedTasks" | "deleteArchivedTasks">;
}

export async function collectArchivedTaskDeletion(workspaces: ArchivedTaskDeletionWorkspace[]) {
  const unique = new Map(
    workspaces.map((workspace) => [
      buildTaskWorkspaceKey(workspace.workspacePath, workspace.workspaceIdentity),
      workspace,
    ]),
  );
  const results = await Promise.all(
    [...unique.values()].map(async (workspace) => {
      if (!workspace.service) return { workspace, targets: null };
      try {
        // 直接读取完整归档集合，不能使用 UI 已折叠或过滤的 items。
        const tasks = await workspace.service.listArchivedTasks({
          workspacePath: workspace.workspacePath,
          workspaceIdentity: workspace.workspaceIdentity,
        });
        const targets = [...new Set(tasks.map((task) => task.taskId))].map((taskId) => ({
          taskId,
          workspacePath: workspace.workspacePath,
          workspaceIdentity: workspace.workspaceIdentity,
        }));
        return { workspace, targets };
      } catch (error) {
        logger.warn("[ArchivedTaskDeletion] 读取归档项目失败", {
          workspaceKey: buildTaskWorkspaceKey(workspace.workspacePath, workspace.workspaceIdentity),
          error,
        });
        return { workspace, targets: null };
      }
    }),
  );
  return {
    groups: results.filter((result) => result.targets !== null),
    count: results.reduce((count, result) => count + (result.targets?.length ?? 0), 0),
    unavailableWorkspaces: results
      .filter((result) => result.targets === null)
      .map((result) => result.workspace.label),
  };
}

export async function deleteArchivedTaskSelection(
  selection: Awaited<ReturnType<typeof collectArchivedTaskDeletion>>,
  onDeleted: (target: ArchivedTaskDeletionTarget) => void,
) {
  let deleted = 0;
  let skipped = 0;
  let failed = 0;
  // 同一 workspace 一次 RPC，让原 source 在逐项事务后统一发事件；独立 source 可以并行。
  await Promise.all(
    selection.groups.map(async ({ workspace, targets }) => {
      if (!targets?.length) return;
      let result: Awaited<ReturnType<ITCodeTaskService["deleteArchivedTasks"]>>;
      try {
        result = await workspace.service!.deleteArchivedTasks({
          workspacePath: workspace.workspacePath,
          workspaceIdentity: workspace.workspaceIdentity,
          taskIds: targets.map((target) => target.taskId),
        });
      } catch (error) {
        failed += targets.length;
        logger.warn("[ArchivedTaskDeletion] 工作区批次删除失败", {
          workspacePath: workspace.workspacePath,
          workspaceIdentity: workspace.workspaceIdentity,
          error,
        });
        return;
      }
      const deletedIds = new Set(result.deletedTaskIds);
      const skippedIds = new Set(result.skippedTaskIds);
      for (const target of targets) {
        if (deletedIds.has(target.taskId)) {
          deleted += 1;
          clearBrowserRecentVisitsForTask(
            target.workspaceIdentity?.trim() || target.workspacePath,
            target.taskId,
          );
          onDeleted(target);
        } else if (skippedIds.has(target.taskId)) {
          skipped += 1;
        } else {
          failed += 1;
        }
      }
    }),
  );
  return { deleted, skipped, failed, unavailableWorkspaces: selection.unavailableWorkspaces };
}

export type SingleArchivedTaskService = Pick<ITCodeTaskService, "deleteTask"> &
  Partial<Pick<ITCodeTaskService, "previewArchivedTaskDeletion" | "permanentlyDeleteArchivedTask">>;

export type SingleArchivedTaskDeletionResult =
  | { status: "cancelled" }
  | {
      status: "deleted";
      legacy: boolean;
      deletedTaskIds: string[];
      retainedArtifacts: number;
    }
  | { status: "blocked" | "incomplete"; reason?: string; message: string };

interface SingleArchivedTaskIntl {
  formatMessage(descriptor: { id: string }, values?: Record<string, string | number>): string;
}

function resolveArchiveReasonText(intl: SingleArchivedTaskIntl, reason?: string): string {
  switch (reason) {
    case "running":
      return intl.formatMessage({ id: "archives.reason.running" });
    case "in-use":
      return intl.formatMessage({ id: "archives.reason.in-use" });
    case "not-found":
      return intl.formatMessage({ id: "archives.reason.not-found" });
    case "not-archived":
      return intl.formatMessage({ id: "archives.reason.not-archived" });
    case "changed":
      return intl.formatMessage({ id: "archives.reason.changed" });
    default:
      return intl.formatMessage({ id: "archives.reason.unavailable" });
  }
}

function isMissingPermanentDeletionMethodError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /Method not found:\s*(?:previewArchivedTaskDeletion|permanentlyDeleteArchivedTask|v4\/storage\/sessionData\/deletion(?:Preview|Execute))\b/i.test(
      error.message,
    )
  );
}

function formatPreviewSections(
  intl: SingleArchivedTaskIntl,
  taskTitle: string,
  preview: V4SessionDeletionPreview,
): string {
  const noneText = intl.formatMessage({ id: "archives.none" });
  const formatSection = (heading: string, items: string[]) =>
    `${heading}\n${items.length ? items.map((item) => `• ${item}`).join("\n") : noneText}`;

  const willDelete = [
    intl.formatMessage(
      { id: "archives.deleteItem" },
      {
        title: taskTitle,
        children: Math.max(0, preview.sessionIds.length - 1),
        files: preview.deletedFiles,
      },
    ),
    ...(preview.incomplete
      ? [intl.formatMessage({ id: "archives.resumeDeletion" }, { title: taskTitle })]
      : []),
  ];

  const retained: string[] = [
    ...preview.forks.map((fork) =>
      intl.formatMessage({ id: "archives.keepFork" }, { title: fork.title || fork.sessionId }),
    ),
    ...preview.retainedArtifacts.map((file) =>
      intl.formatMessage(
        { id: "archives.keepAttachment" },
        {
          name: file.fileName,
          referrers:
            file.referrers.map((ref) => ref.title || ref.sessionId).join(", ") ||
            intl.formatMessage({ id: "archives.previousReference" }),
        },
      ),
    ),
    intl.formatMessage({ id: "archives.keepShares" }),
    intl.formatMessage({ id: "archives.keepExternal" }),
  ];

  return [
    intl.formatMessage({ id: "archives.deleteDescription" }),
    formatSection(intl.formatMessage({ id: "archives.willDelete" }), willDelete),
    formatSection(intl.formatMessage({ id: "archives.willKeep" }), retained),
  ].join("\n\n");
}

function clearAndRemoveDeletedTasks(
  target: ArchivedTaskDeletionTarget,
  sessionIds: readonly string[],
  onDeleted: (deletedTarget: ArchivedTaskDeletionTarget) => void,
): string[] {
  const workspaceKey = target.workspaceIdentity?.trim() || target.workspacePath;
  const deletedIds = [...new Set([target.taskId, ...sessionIds])];
  for (const taskId of deletedIds) {
    clearBrowserRecentVisitsForTask(workspaceKey, taskId);
    onDeleted({
      workspacePath: target.workspacePath,
      workspaceIdentity: target.workspaceIdentity,
      taskId,
    });
  }
  return deletedIds;
}

/**
 * 归档列表单项永久删除：优先走 `previewArchivedTaskDeletion` + `permanentlyDeleteArchivedTask` 协议，
 * 若当前服务或旧远端未实现该接口，则优雅降级到旧 `deleteTask` 确认与清理流程。
 */
export async function deleteSingleArchivedTask(options: {
  task: ArchivedTaskDeletionTarget;
  taskTitle: string;
  taskService: SingleArchivedTaskService;
  intl: SingleArchivedTaskIntl;
  confirmDialog: (payload: ConfirmDialogRequest) => Promise<boolean>;
  onDeleted: (target: ArchivedTaskDeletionTarget) => void;
  onDeletingChange?: (deleting: boolean) => void;
  onNotice?: (message: string) => void;
  createOperationId?: () => string;
}): Promise<SingleArchivedTaskDeletionResult> {
  const {
    task,
    taskTitle,
    taskService,
    intl,
    confirmDialog,
    onDeleted,
    onDeletingChange,
    onNotice,
    createOperationId = createUuid,
  } = options;
  const deleteLabel = intl.formatMessage({ id: "taskList.delete" });
  const targetParams = {
    taskId: task.taskId,
    workspacePath: task.workspacePath,
    ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
  };

  const supportsPermanentDeletion =
    typeof taskService.previewArchivedTaskDeletion === "function" &&
    typeof taskService.permanentlyDeleteArchivedTask === "function";

  if (!supportsPermanentDeletion) {
    const confirmed = await confirmDialog({
      title: intl.formatMessage({ id: "confirmDialog.archivedTaskDeleteTitle" }),
      description: intl.formatMessage({ id: "confirmDialog.archivedTaskDeleteDescription" }),
      confirmLabel: deleteLabel,
      confirmVariant: "destructive",
    });
    if (!confirmed) return { status: "cancelled" };

    onDeletingChange?.(true);
    try {
      await taskService.deleteTask(targetParams);
      const deletedTaskIds = clearAndRemoveDeletedTasks(task, [], onDeleted);
      return { status: "deleted", legacy: true, deletedTaskIds, retainedArtifacts: 0 };
    } finally {
      onDeletingChange?.(false);
    }
  }

  let approvedPreview: V4SessionDeletionPreview | null = null;
  let blockedReason: string | undefined;
  let fallbackToLegacy = false;

  const confirmed = await confirmDialog({
    intent: "archive-management-delete",
    title: intl.formatMessage({ id: "archives.deleteTask" }, { title: taskTitle }),
    description: intl.formatMessage({ id: "archives.checkingDescription" }),
    confirmLabel: intl.formatMessage({ id: "archives.checking" }),
    confirmDisabled: true,
    confirmVariant: "destructive",
    scrollableDescription: true,
    prepare: async ({ signal, update }) => {
      try {
        const preview = await taskService.previewArchivedTaskDeletion!(targetParams);
        if (signal.aborted) return;
        if (preview.blockedReason) {
          blockedReason = preview.blockedReason;
          update({
            description: `${intl.formatMessage({ id: "archives.cannotDelete" })}\n• ${resolveArchiveReasonText(intl, preview.blockedReason)}`,
            confirmLabel: intl.formatMessage({ id: "archives.delete" }),
            confirmDisabled: true,
          });
          return;
        }
        approvedPreview = preview;
        update({
          description: formatPreviewSections(intl, taskTitle, preview),
          confirmLabel: intl.formatMessage({ id: "archives.delete" }),
          confirmDisabled: false,
        });
      } catch (error) {
        if (signal.aborted) return;
        if (isMissingPermanentDeletionMethodError(error)) {
          fallbackToLegacy = true;
          update({
            title: intl.formatMessage({ id: "confirmDialog.archivedTaskDeleteTitle" }),
            description: intl.formatMessage({ id: "confirmDialog.archivedTaskDeleteDescription" }),
            confirmLabel: deleteLabel,
            confirmDisabled: false,
          });
          return;
        }
        blockedReason = "unavailable";
        logger.warn("[ArchivedTaskDeletion] 单项永久删除预检失败", {
          taskId: task.taskId,
          workspaceIdentity: task.workspaceIdentity,
          error,
        });
        update({
          description: `${intl.formatMessage({ id: "archives.cannotDelete" })}\n• ${resolveArchiveReasonText(intl)}`,
          confirmLabel: intl.formatMessage({ id: "archives.delete" }),
          confirmDisabled: true,
        });
      }
    },
  });

  if (!confirmed) return { status: "cancelled" };

  if (!fallbackToLegacy && !approvedPreview) {
    const message = resolveArchiveReasonText(intl, blockedReason);
    onNotice?.(message);
    return { status: "blocked", reason: blockedReason, message };
  }

  onDeletingChange?.(true);
  try {
    if (fallbackToLegacy) {
      await taskService.deleteTask(targetParams);
      const deletedTaskIds = clearAndRemoveDeletedTasks(task, [], onDeleted);
      return { status: "deleted", legacy: true, deletedTaskIds, retainedArtifacts: 0 };
    }

    let result: V4SessionDeletionResult;
    try {
      result = await taskService.permanentlyDeleteArchivedTask!({
        ...targetParams,
        revision: approvedPreview!.revision,
        operationId: createOperationId(),
      });
    } catch (error) {
      if (isMissingPermanentDeletionMethodError(error)) {
        await taskService.deleteTask(targetParams);
        const deletedTaskIds = clearAndRemoveDeletedTasks(task, [], onDeleted);
        return { status: "deleted", legacy: true, deletedTaskIds, retainedArtifacts: 0 };
      }
      throw error;
    }

    if (result.status !== "deleted") {
      const message =
        result.status === "incomplete"
          ? intl.formatMessage({ id: "archives.incomplete" })
          : resolveArchiveReasonText(intl, result.reason);
      onNotice?.(message);
      return { status: result.status, reason: result.reason, message };
    }

    const deletedTaskIds = clearAndRemoveDeletedTasks(task, result.sessionIds, onDeleted);
    return {
      status: "deleted",
      legacy: false,
      deletedTaskIds,
      retainedArtifacts: result.retainedArtifacts,
    };
  } finally {
    onDeletingChange?.(false);
  }
}
