import { useState } from "react";
import { Ellipsis, GitBranch, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { Spinner } from "@/components/ui/spinner.js";
import { toast } from "@/components/ui/toast.js";
import { cn } from "@/components/lib/utils.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { useFileContextActions } from "@/hooks/useFileContextActions.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useRelativeTime, useTCodeIntl } from "@/i18n/IntlProvider.js";
import { getEditorDisplayName } from "@/lib/openWithEditors.js";
import { logger } from "@/logger.js";
import { formatBytes } from "@/resource-manager/resourceUsageView.js";
import { getFileManagerLabel } from "@/workspace-file-tree/helpers.js";
import type {
  ManagedWorktreeError,
  ManagedWorktreeInventoryEntry,
  ManagedWorktreeUsage,
} from "./contract.js";
import {
  describeInventoryError,
  worktreeTitle,
  type WorktreeOpenActions,
  type WorktreeTaskTarget,
} from "./worktreeInventoryRowModel.js";
import { WorktreeStatusBadge, WorktreeTaskActions } from "./WorktreeInventoryRowParts.js";

export function WorktreeInventoryRow({
  entry,
  usage,
  measured,
  removingLocally,
  rowError,
  openActions,
  onOpenTask,
  onDelete,
  onPrune,
}: {
  entry: ManagedWorktreeInventoryEntry;
  usage: ManagedWorktreeUsage | null | undefined;
  measured: boolean;
  removingLocally: boolean;
  rowError?: ManagedWorktreeError;
  openActions: WorktreeOpenActions;
  onOpenTask?(target: WorktreeTaskTarget): void;
  onDelete(): void;
  onPrune(): Promise<void>;
}) {
  const { intl } = useTCodeIntl();
  const msg = (id: string, values?: Record<string, string>) =>
    intl.formatMessage({ id: `git.managedWorktree.manage.${id}` }, values);
  const relative = useRelativeTime();
  const platform = usePlatform();
  const [pruning, setPruning] = useState(false);
  const [pruneError, setPruneError] = useState<string | null>(null);
  const { copyPath, revealInFileManager } = useFileContextActions({
    canOpenLocalFileManager: openActions.canReveal,
    isRemoteWorkspace: Boolean(openActions.remoteTarget),
    ...(openActions.remoteTarget ? { remoteTarget: openActions.remoteTarget } : {}),
  });

  const removing = removingLocally || entry.removal?.status === "removing";
  const removeFailed = entry.removal?.status === "failed" ? entry.removal.error : null;
  const error = rowError ?? removeFailed;
  const described = error
    ? describeInventoryError(intl, error)
    : pruneError
      ? { message: msg("pruneFailed"), detail: pruneError }
      : null;
  const ok = entry.state === "ok";
  const title = worktreeTitle(intl, entry);
  const branch = entry.branchName
    ? entry.branchName
    : entry.head
      ? msg("detached", { sha: entry.head.slice(0, 7) })
      : null;
  const lastModifiedAt = usage?.lastModifiedAt ?? null;
  const times = [
    entry.createdAt !== null ? msg("created", { time: relative(entry.createdAt) }) : null,
    lastModifiedAt !== null ? msg("modified", { time: relative(lastModifiedAt) }) : null,
  ].filter((value): value is string => value !== null);
  // 源仓库不存在时无法检查改动，有任务使用就不能删除；普通脏目录由确认框告知丢弃风险。
  const deleteBlockedReason =
    entry.tasks.length === 0
      ? undefined
      : entry.state === "source-missing"
        ? msg("error.tasks")
        : entry.dirty === true && !entry.supportsConfirmedTaskRemoval
          ? msg("error.dirty")
          : undefined;

  const openInEditor = async () => {
    const editor = openActions.editor;
    if (!editor) return;
    const result = await platform.openInEditor(editor.id, entry.path, {
      pathKind: "directory",
      ...(openActions.remoteTarget ? { remoteTarget: openActions.remoteTarget } : {}),
    });
    if (result.success) return;
    logger.warn("[managed-worktree] 在编辑器中打开 worktree 失败", {
      path: entry.path,
      editor: editor.id,
      error: result.error ?? "unknown-error",
    });
    toast(msg("openInEditorFailed", { editor: getEditorDisplayName(editor, intl) }));
  };

  const prune = async () => {
    setPruning(true);
    setPruneError(null);
    try {
      await onPrune();
      logger.info("[managed-worktree] 已清理缺失 worktree 记录", { sourceRoot: entry.sourceRoot });
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      logger.warn("[managed-worktree] 清理 worktree 记录失败", {
        sourceRoot: entry.sourceRoot,
        error: detail,
      });
      setPruneError(detail);
    } finally {
      setPruning(false);
    }
  };

  return (
    <div
      data-testid="managed-worktree-row"
      data-path={entry.path}
      data-state={entry.state}
      data-busy-rejection={
        error?.code === "worktree-in-use" && error.detail === "running" ? "true" : undefined
      }
      data-removing={removing ? "true" : undefined}
      className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:gap-3"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <ControlHintTooltip title={entry.path} triggerClassName="min-w-0 max-w-full">
            <span className="block min-w-0 truncate text-ui-base font-medium text-foreground">
              {title}
            </span>
          </ControlHintTooltip>
          {entry.tasks.length === 0 ? (
            <WorktreeStatusBadge tone="neutral">{msg("status.noTasks")}</WorktreeStatusBadge>
          ) : null}
          {entry.dirty ? (
            <WorktreeStatusBadge tone="warning">{msg("status.dirty")}</WorktreeStatusBadge>
          ) : null}
          {entry.state === "missing" ? (
            <WorktreeStatusBadge tone="neutral">{msg("status.missing")}</WorktreeStatusBadge>
          ) : null}
          {entry.state === "source-missing" ? (
            <WorktreeStatusBadge tone="warning">{msg("status.sourceMissing")}</WorktreeStatusBadge>
          ) : null}
          {entry.state === "removal-leftover" ? (
            <WorktreeStatusBadge tone="warning">
              {msg("status.removalLeftover")}
            </WorktreeStatusBadge>
          ) : null}
          {entry.creating ? (
            <WorktreeStatusBadge tone="neutral">{msg("status.creating")}</WorktreeStatusBadge>
          ) : null}
          {removing ? (
            <WorktreeStatusBadge tone="neutral" testId="managed-worktree-status-removing">
              {msg("status.removing")}
            </WorktreeStatusBadge>
          ) : removeFailed ? (
            <WorktreeStatusBadge tone="destructive">
              {msg("status.removeFailed")}
            </WorktreeStatusBadge>
          ) : null}
        </div>
        {branch ? (
          <div className="flex min-w-0 items-center gap-1.5 text-ui-sm text-foreground-subtle">
            <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate font-mono">{branch}</span>
            {entry.commitSubject ? (
              <>
                <span className="shrink-0" aria-hidden="true">
                  ·
                </span>
                <span className="min-w-0 flex-1 truncate">{entry.commitSubject}</span>
              </>
            ) : null}
          </div>
        ) : null}
        {times.length > 0 ? (
          <div className="text-ui-sm text-foreground-subtlest">{times.join(" · ")}</div>
        ) : null}
        {described ? (
          <p role="alert" className="break-words text-ui-sm text-destructive">
            {described.message}
            {described.detail ? (
              <span className="mt-0.5 block break-all font-mono text-foreground-subtle">
                {described.detail}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-row items-center justify-between gap-2 sm:flex-col sm:items-end">
        <ControlHintTooltip title={msg("sizeEstimate")}>
          <span
            data-testid="managed-worktree-size"
            data-bytes={usage ? String(usage.bytes) : undefined}
            className="text-ui-sm tabular-nums text-foreground-subtle"
          >
            {entry.state === "missing" || removing
              ? null
              : !measured
                ? msg("measuring")
                : usage
                  ? formatBytes(usage.bytes)
                  : null}
          </span>
        </ControlHintTooltip>
        <div className="flex items-center gap-1">
          {removing ? (
            <Spinner className="size-3.5 text-foreground-subtle" />
          ) : (
            <>
              {onOpenTask ? (
                <WorktreeTaskActions
                  tasks={entry.tasks}
                  onOpen={(task) => onOpenTask(openActions.toTaskTarget(task))}
                />
              ) : null}
              {entry.state === "missing" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  data-testid="managed-worktree-prune"
                  disabled={pruning || !entry.sourceRoot}
                  onClick={() => void prune()}
                >
                  {pruning ? <Spinner className="size-3.5" /> : null}
                  {msg("prune")}
                </Button>
              ) : entry.creating ? null : (
                <ControlHintTooltip title={deleteBlockedReason ?? msg("delete")}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-md"
                    aria-label={msg("delete")}
                    aria-disabled={deleteBlockedReason ? true : undefined}
                    data-testid="managed-worktree-delete"
                    className={cn(
                      "text-foreground-subtle hover:text-destructive",
                      deleteBlockedReason &&
                        "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-foreground-subtle",
                    )}
                    onClick={() => {
                      if (!deleteBlockedReason) onDelete();
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </ControlHintTooltip>
              )}
            </>
          )}
          <DropdownMenu modal={false}>
            <ControlHintTooltip title={msg("more")}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-md"
                  aria-label={msg("more")}
                  data-testid="managed-worktree-more"
                  className="text-foreground-subtle hover:text-foreground"
                >
                  <Ellipsis className="size-3.5" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
            </ControlHintTooltip>
            <DropdownMenuContent align="end">
              {ok && openActions.editor ? (
                <DropdownMenuItem
                  data-testid="managed-worktree-open-editor"
                  onSelect={() => void openInEditor()}
                >
                  {intl.formatMessage(
                    { id: "appHeader.openInEditor" },
                    { editor: getEditorDisplayName(openActions.editor, intl) },
                  )}
                </DropdownMenuItem>
              ) : null}
              {entry.state !== "missing" && openActions.canReveal ? (
                <DropdownMenuItem
                  data-testid="managed-worktree-reveal"
                  onSelect={() => void revealInFileManager({ path: entry.path, kind: "directory" })}
                >
                  {getFileManagerLabel(intl)}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                data-testid="managed-worktree-copy-path"
                onSelect={() => void copyPath({ path: entry.path, kind: "directory" })}
              >
                {intl.formatMessage({ id: "appHeader.copyPath" })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
