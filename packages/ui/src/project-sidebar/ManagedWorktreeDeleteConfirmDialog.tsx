import type { ManagedWorktreeEntry } from "./contract.js";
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
import { Spinner } from "@/components/ui/spinner.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

function worktreeName(entry: ManagedWorktreeEntry): string {
  return entry.path.split(/[\\/]/).filter(Boolean).pop() ?? entry.path;
}

/** 受管 Worktree 删除二次确认弹窗。 */
export function ManagedWorktreeDeleteConfirmDialog({
  confirming,
  removing,
  onCancel,
  onConfirm,
}: {
  confirming: ManagedWorktreeEntry | null;
  removing: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  const { intl } = useTCodeIntl();
  const msg = (id: string, values?: Record<string, string>) =>
    intl.formatMessage({ id: `git.managedWorktree.dialog.${id}` }, values);

  return (
    <AlertDialog
      open={Boolean(confirming)}
      onOpenChange={(open) => {
        // 删除进行中不允许关闭确认框，避免结果回写到已离开的上下文。
        if (!open && !removing) onCancel();
      }}
    >
      <AlertDialogContent data-testid="managed-worktree-delete-confirm">
        {confirming ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle className="break-words">
                {msg("confirm.title", { name: worktreeName(confirming) })}
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <ul className="list-disc space-y-1 pl-5">
                  <li>{msg("confirm.directory")}</li>
                  <li>{msg("confirm.ignored")}</li>
                  {confirming.dirty && confirming.tasks.length === 0 ? (
                    <li className="text-destructive">{msg("confirm.discardChanges")}</li>
                  ) : null}
                  <li>{msg("confirm.tasks")}</li>
                </ul>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <p className="break-all font-mono text-ui-sm text-foreground-subtle">
              {confirming.path}
            </p>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={removing}>
                {intl.formatMessage({ id: "common.cancel" })}
              </AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                data-testid="managed-worktree-delete-confirm-action"
                disabled={removing}
                onClick={(event) => {
                  // Action 默认点击即关闭；需要等删除结果，由 confirmRemove 结束后关闭。
                  event.preventDefault();
                  onConfirm();
                }}
              >
                {removing ? <Spinner className="size-3.5" /> : null}
                {intl.formatMessage({ id: "common.delete" })}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}
