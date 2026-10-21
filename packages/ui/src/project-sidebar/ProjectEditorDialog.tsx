import { useState } from "react";
import type { VirtualProject } from "@tcode/services";
import { Plus, Star, Trash2 } from "lucide-react";
import { DirectoryBrowser } from "@/DirectoryBrowser.js";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { ProjectSource } from "./contract.js";

/**
 * 目录选择通过所属 Host 的现有文件服务完成；表单不改变正在运行任务的 cwd。
 * 远端目录仍通过所属 Host 读取；目录可失效，但仅修改名称时仍可保存历史项目。
 */
export function ProjectEditorDialog({
  source,
  project,
  online,
  onClose,
  onSaved,
}: {
  source: ProjectSource;
  project?: VirtualProject;
  online: boolean;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const { intl } = useTCodeIntl();
  const msg = (id: string) => intl.formatMessage({ id });
  const [name, setName] = useState(project?.name ?? "");
  const [roots, setRoots] = useState(project?.roots.map((root) => root.rootPath) ?? []);
  const [primary, setPrimary] = useState(
    project?.roots.find((root) => root.isPrimary)?.rootPath ?? "",
  );
  const [browsing, setBrowsing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rootsChanged =
    JSON.stringify(roots) !== JSON.stringify(project?.roots.map((root) => root.rootPath) ?? []);
  const save = async () => {
    if (busy || !online) return;
    setBusy(true);
    setError("");
    try {
      await source.services.projectService!.saveProject({
        ...(project ? { id: project.id } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(!project || rootsChanged
          ? { roots, ...(primary ? { primaryRoot: primary } : {}) }
          : primary && primary !== project.roots.find((root) => root.isPrimary)?.rootPath
            ? { primaryRoot: primary }
            : {}),
      });
      await onSaved();
      onClose();
    } catch {
      setError(msg("project.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          if (browsing) setBrowsing(false);
          else onClose();
        }
      }}
    >
      <DialogContent
        className={`flex max-h-[85dvh] max-w-xl flex-col overflow-hidden p-0 ${browsing ? "h-[min(36rem,85dvh)]" : ""}`}
        closeLabel={msg("common.close")}
        aria-describedby="project-editor-description"
      >
        <DialogHeader className="shrink-0 px-6 pt-6">
          <DialogTitle>
            {msg(browsing ? "directoryBrowser.title" : project ? "project.edit" : "project.create")}
          </DialogTitle>
          <DialogDescription id="project-editor-description">
            {msg(source.key !== "local" ? "project.remoteDirectoryHint" : "project.directoryHint")}
          </DialogDescription>
        </DialogHeader>
        {browsing ? (
          <div className="flex min-h-0 flex-1 flex-col px-6 pb-4">
            <DirectoryBrowser
              embedded
              showSelectionFooter
              services={source.services}
              onCancel={() => setBrowsing(false)}
              onSelect={(path) => {
                setRoots((current) => (current.includes(path) ? current : [...current, path]));
                setPrimary((current) => current || path);
                setBrowsing(false);
              }}
            />
          </div>
        ) : (
          <>
            <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-4">
              <label className="block space-y-2 text-ui-base">
                {msg("project.name")}
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={200}
                  placeholder={msg("project.defaultName")}
                  disabled={busy || !online}
                  autoFocus
                />
              </label>
              <div className="space-y-2">
                <p className="text-ui-base font-medium">{msg("project.directories")}</p>
                {!roots.length ? (
                  <p className="text-ui-sm text-foreground-subtle">
                    {msg("project.emptyDirectories")}
                  </p>
                ) : null}
                {roots.map((path) => (
                  <div key={path} className="flex min-w-0 items-center gap-2 rounded-lg border p-2">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={msg("project.setPrimary")}
                      title={msg("project.setPrimary")}
                      aria-pressed={primary === path}
                      disabled={busy || !online}
                      onClick={() => setPrimary(path)}
                    >
                      <Star
                        className={primary === path ? "size-4 fill-current text-primary" : "size-4"}
                      />
                    </Button>
                    <span className="min-w-0 flex-1 break-all text-ui-sm" title={path}>
                      {path}
                    </span>
                    {primary === path ? (
                      <span className="shrink-0 text-ui-xs text-foreground-subtle">
                        {msg("project.primary")}
                      </span>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={msg("project.removeDirectory")}
                      disabled={busy || !online}
                      onClick={() => {
                        const next = roots.filter((root) => root !== path);
                        setRoots(next);
                        if (primary === path) setPrimary(next[0] ?? "");
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setBrowsing(true)}
                  disabled={busy || !online || Boolean(source.key !== "local" && roots.length)}
                >
                  <Plus className="size-4" />
                  {msg("project.addDirectory")}
                </Button>
              </div>
              {error ? (
                <p role="alert" className="break-words text-ui-sm text-destructive">
                  {error}
                </p>
              ) : null}
              {!online ? (
                <p role="alert" className="text-ui-sm text-destructive">
                  {msg("project.offline")}
                </p>
              ) : null}
            </div>
            <DialogFooter className="shrink-0 border-t px-6 py-4">
              <Button variant="outline" disabled={busy} onClick={onClose}>
                {msg("common.cancel")}
              </Button>
              <Button
                disabled={busy || !online || Boolean(source.key !== "local" && roots.length !== 1)}
                onClick={() => {
                  void save();
                }}
              >
                {msg(busy ? "common.loading" : "common.save")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
