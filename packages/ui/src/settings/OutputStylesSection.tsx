import { useEffect, useState } from "react";
import { Check, Pencil, Plus, Trash2, Upload } from "lucide-react";
import type { OutputStyle } from "@tcode/shared";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Textarea } from "@/components/ui/textarea.js";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog.js";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog.js";
import { useOutputStyleService } from "@/hooks/useOutputStyleService.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { SettingsGroupCard } from "./SettingsPageParts.js";

export function OutputStylesSection() {
  const { intl } = useTCodeIntl();
  const t = (key: string) => intl.formatMessage({ id: `settings.outputStyles.${key}` });
  const owner = useOutputStyleService();
  const platform = usePlatform();
  const [editor, setEditor] = useState<{
    id?: string;
    name: string;
    description: string;
    content: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<OutputStyle | null>(null);
  useEffect(() => {
    setEditor(null);
    setDeleting(null);
  }, [owner.scopeToken]);
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="settings-output-styles">
      <p className="text-ui-base text-foreground-subtle">{t("description")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={owner.busy || owner.loading}
          onClick={() => setEditor({ name: "", description: "", content: "" })}
          data-testid="output-style-create"
        >
          <Plus />
          {t("create")}
        </Button>
        <Button
          variant="outline"
          disabled={owner.busy || owner.loading}
          onClick={() => {
            void owner.importSelectedFile(() => platform.selectFile());
          }}
          data-testid="output-style-import"
        >
          <Upload />
          {t("import")}
        </Button>
      </div>
      {owner.loading ? (
        <p role="status" className="text-ui-base text-foreground-subtle">
          {t("loading")}
        </p>
      ) : null}
      {owner.error ? (
        <div role="alert" className="flex min-w-0 flex-col gap-2 text-ui-base text-destructive">
          <p>{t("failed")}</p>
          <details>
            <summary>{t("errorDetails")}</summary>
            <p className="break-words">{owner.error}</p>
          </details>
          <Button
            variant="outline"
            className="self-start"
            disabled={owner.busy || owner.loading}
            onClick={() => {
              void owner.refresh();
            }}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}
      <SettingsGroupCard>
        {owner.styles.map((style) => (
          <div
            key={style.id}
            className="flex min-w-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
            data-testid="output-style-row"
          >
            <div className="min-w-0 flex-1 basis-40">
              <p className="flex items-center gap-2 break-words text-ui-base font-medium">
                {style.id === "default" ? t("default") : style.name}
                {style.enabled ? (
                  <Check aria-label={t("active")} className="size-4 shrink-0" />
                ) : null}
              </p>
              {style.description ? (
                <p className="mt-1 break-words text-ui-sm text-foreground-subtle">
                  {style.id === "default" ? t("defaultDescription") : style.description}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={owner.busy || style.enabled}
                onClick={() => {
                  void owner.select(style.id);
                }}
                data-testid="output-style-select"
              >
                {t("select")}
              </Button>
              {!style.isBuiltIn ? (
                <>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    disabled={owner.busy}
                    aria-label={t("edit")}
                    onClick={() =>
                      setEditor({
                        id: style.id,
                        name: style.name,
                        description: style.description,
                        content: style.content,
                      })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    disabled={owner.busy}
                    aria-label={t("delete")}
                    onClick={() => setDeleting(style)}
                  >
                    <Trash2 />
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        ))}
      </SettingsGroupCard>
      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open && !owner.busy) setEditor(null);
        }}
      >
        <DialogContent className="flex max-h-[85vh] min-w-0 flex-col overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editor?.id ? t("edit") : t("create")}</DialogTitle>
          </DialogHeader>
          {editor ? (
            <form
              className="flex min-w-0 flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void owner.save(editor, editor.id).then((saved) => {
                  if (saved) setEditor(null);
                });
              }}
            >
              <label className="flex flex-col gap-1 text-ui-base">
                {t("name")}
                <Input
                  value={editor.name}
                  maxLength={160}
                  required
                  disabled={owner.busy}
                  onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                  data-testid="output-style-name"
                />
              </label>
              <label className="flex flex-col gap-1 text-ui-base">
                {t("summary")}
                <Input
                  value={editor.description}
                  maxLength={2048}
                  disabled={owner.busy}
                  onChange={(event) => setEditor({ ...editor, description: event.target.value })}
                />
              </label>
              <label className="flex min-h-0 flex-col gap-1 text-ui-base">
                {t("content")}
                <Textarea
                  value={editor.content}
                  required
                  disabled={owner.busy}
                  className="min-h-48 resize-y"
                  onChange={(event) => setEditor({ ...editor, content: event.target.value })}
                  data-testid="output-style-content"
                />
              </label>
              {owner.error ? (
                <p role="alert" className="text-ui-base text-destructive">
                  {owner.error}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={owner.busy}
                  onClick={() => setEditor(null)}
                >
                  {t("cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={owner.busy || !editor.name.trim() || !editor.content.trim()}
                  data-testid="output-style-save"
                >
                  {t("save")}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !owner.busy) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={owner.busy}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={owner.busy}
              onClick={(event) => {
                event.preventDefault();
                if (deleting)
                  void owner.remove(deleting.id).then((removed) => {
                    if (removed) setDeleting(null);
                  });
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
