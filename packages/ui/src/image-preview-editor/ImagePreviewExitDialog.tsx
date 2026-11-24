import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.js";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";

/** 存在未添加标注时拦截关闭/切换图片的确认弹窗。 */
export function ImagePreviewExitDialog({
  pendingExit,
  saving,
  onCancel,
  onDiscard,
  onSave,
}: {
  pendingExit: (() => void) | null;
  saving: boolean;
  onCancel: () => void;
  onDiscard: (proceed: () => void) => void;
  onSave: () => void;
}) {
  const { intl } = useTCodeIntl();
  const keepEditingRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog
      open={Boolean(pendingExit)}
      onOpenChange={(open) => {
        if (!open && !saving) onCancel();
      }}
    >
      <AlertDialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keepEditingRef.current?.focus();
        }}
        onKeyDown={(event) => event.stopPropagation()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (!saving) onCancel();
        }}
      >
        <AlertDialogTitle>
          {intl.formatMessage({ id: "imageEditor.unsavedTitle" })}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {intl.formatMessage({ id: "imageEditor.unsavedDescription" })}
        </AlertDialogDescription>
        <AlertDialogFooter>
          <Button ref={keepEditingRef} variant="ghost" disabled={saving} onClick={onCancel}>
            {intl.formatMessage({ id: "imageEditor.keepEditing" })}
          </Button>
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => {
              if (!pendingExit) return;
              onDiscard(pendingExit);
            }}
          >
            {intl.formatMessage({ id: "imageEditor.discard" })}
          </Button>
          <Button disabled={saving} onClick={onSave}>
            {intl.formatMessage({ id: "workspaceFileTree.addToChat" })}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
