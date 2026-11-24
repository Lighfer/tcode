import { useState, type ReactNode } from "react";
import { ChevronDown, Cloud, Folder, FolderOpen, Plus } from "lucide-react";
import type { CreateTaskRequest } from "@/app-shell/types.js";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { toast } from "@/components/ui/toast.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import { getPathLeaf } from "@/lib/path.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { resolveProjectCreationSource } from "./view.js";

/** 项目选择只导航到对应草稿；不同项目保存各自正文，不复制或发送另一项目的输入。 */
export function ProjectDraftMenu({
  workspacePath,
  workspaceIdentity,
  onCreateTask,
  onOpenFolder,
  onOpenRemoteWorkspace,
  fallback,
}: {
  workspacePath: string;
  workspaceIdentity?: string;
  onCreateTask(request: CreateTaskRequest): void;
  onOpenFolder(): void;
  onOpenRemoteWorkspace?: () => void;
  fallback: ReactNode;
}) {
  const directory = useProjectDirectory();
  const { intl } = useTCodeIntl();
  const projectId = useTCodeSessionStore(
    (store) => store.getWorkspaceState(workspacePath, workspaceIdentity).draftProjectId,
  );
  const current = directory?.snapshots
    .flatMap((snapshot) => snapshot.tree.projects)
    .find((project) => project.id === projectId);
  const [busy, setBusy] = useState(false);
  if (!directory || !directory.snapshots.some((item) => !item.loading && !item.error))
    return fallback;
  const creationSource = resolveProjectCreationSource(directory.snapshots, workspaceIdentity);
  const label = current?.name || getPathLeaf(workspacePath);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          className="max-w-full min-w-0 gap-1.5 px-1 text-foreground-subtle"
          title={current?.roots.map((root) => root.rootPath).join("\n") || workspacePath}
        >
          <Folder className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{label}</span>
          {current && current.roots.length > 1 ? (
            <span className="shrink-0 text-ui-xs">{current.roots.length}</span>
          ) : null}
          <ChevronDown className="size-3 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="top"
        // 菜单向上展开会覆盖标题栏；原生拖拽区会吞掉点击，需将整个菜单排除拖拽命中。
        className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto [app-region:no-drag]"
      >
        {directory.snapshots.map((snapshot) => (
          <div key={snapshot.source.key}>
            {snapshot.source.remoteSessionId ? (
              <DropdownMenuLabel className="truncate">{snapshot.source.label}</DropdownMenuLabel>
            ) : null}
            {snapshot.tree.projects
              .filter((project) => !project.deleted)
              .map((project) => (
                <DropdownMenuItem
                  key={project.id}
                  disabled={
                    busy ||
                    !snapshot.online ||
                    Boolean(snapshot.error) ||
                    project.primaryRootStatus === "missing" ||
                    project.primaryRootStatus === "unavailable"
                  }
                  onSelect={() => {
                    setBusy(true);
                    void directory
                      .openProjectDraft(snapshot.source.key, project.id, onCreateTask)
                      .catch(() => toast(intl.formatMessage({ id: "project.actionFailed" })))
                      .finally(() => setBusy(false));
                  }}
                >
                  <Folder className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                </DropdownMenuItem>
              ))}
          </div>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() =>
            onCreateTask({ projectId: null, targetWorkspace: { workspacePath, workspaceIdentity } })
          }
        >
          {intl.formatMessage({ id: "project.currentDirectoryUnclassified" })}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!creationSource}
          onSelect={() => creationSource && directory.editProject(creationSource.source.key)}
        >
          <Plus className="size-4" />
          {intl.formatMessage({ id: "project.create" })}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onOpenFolder}>
          <FolderOpen className="size-4" />
          {intl.formatMessage({ id: "workspace.openFolder" })}
        </DropdownMenuItem>
        {onOpenRemoteWorkspace ? (
          <DropdownMenuItem onSelect={onOpenRemoteWorkspace}>
            <Cloud className="size-4" />
            {intl.formatMessage({ id: "remote.trigger" })}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
