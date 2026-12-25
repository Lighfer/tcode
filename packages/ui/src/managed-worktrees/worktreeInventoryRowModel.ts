import { useEffect, useMemo, useState } from "react";
import {
  buildRemoteWorkspaceIdentity,
  createOpenInEditorRemoteTarget,
  type EditorInfo,
  type OpenInEditorRemoteTarget,
} from "@tcode/shared";
import { usePlatform } from "@/hooks/usePlatform.js";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import { readLastSelectedEditorId } from "@/lib/editorPreference.js";
import { isFileManagerOpenTarget } from "@/lib/openWithEditors.js";
import { resolveWorkspaceEditorSelection } from "@/lib/workspaceEditorSelection.js";
import { logger } from "@/logger.js";
import type {
  ManagedWorktreeError,
  ManagedWorktreeInventoryEntry,
  ManagedWorktreeInventoryTask,
} from "./contract.js";
import type { WorktreeDevice } from "./worktreeDevices.js";

/** 打开任务的目标；远端设备的 identity 由 renderer 按当前设备构造。 */
export interface WorktreeTaskTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}

export interface WorktreeOpenActions {
  /** 在编辑器中打开；null = 这台设备没有可用编辑器。 */
  editor: EditorInfo | null;
  remoteTarget?: OpenInEditorRemoteTarget;
  /** 本机或 WSL：可以在文件管理器中显示。 */
  canReveal: boolean;
  /** 本机任务直接传 workspacePath；远端任务带该设备的稳定 identity。 */
  toTaskTarget(task: ManagedWorktreeInventoryTask): WorktreeTaskTarget;
}

/** 本机与远端设备的打开方式；远端连接参数已由 RemoteTarget 去敏后构造。 */
export function useWorktreeOpenActions(device: WorktreeDevice): WorktreeOpenActions {
  const platform = usePlatform();
  const remoteTarget = useMemo(
    () => (device.kind === "remote" ? createOpenInEditorRemoteTarget(device.target) : undefined),
    [device],
  );
  const [installed, setInstalled] = useState<EditorInfo[]>([]);

  useEffect(() => {
    let disposed = false;
    platform
      .getInstalledEditors()
      .then((editors) => {
        if (!disposed) setInstalled(editors);
      })
      .catch((error: unknown) => {
        logger.warn("[managed-worktree] 获取已安装编辑器失败", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    return () => {
      disposed = true;
    };
  }, [platform]);

  return useMemo(() => {
    const unknownRemote = device.kind === "remote" && !remoteTarget;
    const selection = resolveWorkspaceEditorSelection({
      installedEditors: unknownRemote ? [] : installed,
      selectedEditorId: readLastSelectedEditorId(),
      ...(remoteTarget ? { remoteTarget } : {}),
    });
    const editor =
      selection.selectedEditor && !isFileManagerOpenTarget(selection.selectedEditor)
        ? selection.selectedEditor
        : (selection.availableEditors.find((item) => !isFileManagerOpenTarget(item)) ?? null);
    return {
      editor,
      ...(remoteTarget ? { remoteTarget } : {}),
      canReveal: device.kind === "local" || remoteTarget?.kind === "wsl",
      toTaskTarget: (task) =>
        device.kind === "remote"
          ? {
              workspacePath: task.workspacePath,
              workspaceIdentity: buildRemoteWorkspaceIdentity(task.workspacePath, device.target),
              taskId: task.taskId,
            }
          : { workspacePath: task.workspacePath, taskId: task.taskId },
    };
  }, [device, installed, remoteTarget]);
}

/** 主标题：使用它的第一个任务的标题；没有任务时为 `<仓库名> · <bucket>`。 */
export function worktreeTitle(intl: IntlInstance, entry: ManagedWorktreeInventoryEntry): string {
  const [first] = entry.tasks;
  if (first) {
    return first.title || intl.formatMessage({ id: "git.managedWorktree.manage.untitledTask" });
  }
  return intl.formatMessage(
    { id: "git.managedWorktree.name" },
    { repo: entry.name, bucket: entry.bucket },
  );
}

/** 只按结构化 code 与 in-use detail 选择文案，不解析 git 原始报错。 */
export function describeInventoryError(
  intl: IntlInstance,
  error: ManagedWorktreeError,
): { message: string; detail?: string } {
  const msg = (id: string) => intl.formatMessage({ id: `git.managedWorktree.manage.${id}` });
  if (error.code === "worktree-dirty") return { message: msg("error.dirty") };
  if (error.code === "worktree-in-use" && error.detail === "running") {
    return { message: msg("error.running") };
  }
  if (error.code === "worktree-in-use" && error.detail === "terminal") {
    return { message: msg("error.terminal") };
  }
  if (error.code === "worktree-in-use" && error.detail === "creating") {
    return { message: msg("error.creating") };
  }
  if (error.code === "worktree-in-use" && error.detail === "tasks") {
    return { message: msg("error.tasks") };
  }
  if (error.code === "worktree-in-use" && error.detail === "removing") {
    return { message: msg("error.removing") };
  }
  if (error.code === "session-close-failed") return { message: msg("error.sessionClose") };
  return { message: msg("error.generic"), detail: error.detail || error.code };
}
