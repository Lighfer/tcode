import { useLayoutEffect, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen, MoreHorizontal, Plus } from "lucide-react";
import { buildRemoteWorkspaceIdentity } from "@tcode/shared";
import type { VirtualProject } from "@tcode/services";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { toast } from "@/components/ui/toast.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { parseWorkbenchSessionDragPayload } from "@/v4/workbenchDragDrop.js";
import { ManagedWorktreeCreatingRows } from "@/managed-worktrees/index.js";
import { ProjectTaskList } from "./ProjectTaskList.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { matchesRevealTask, useTaskRevealTarget } from "./task-reveal.js";
import type { LogicalProjectsProps, ProjectSourceSnapshot } from "./contract.js";
import { PROJECT_NODE_INITIAL_TASK_COUNT } from "./projectTaskVisibility.js";

const PROJECT_DRAG = "application/x-tcode-project";

/** 项目行的展开属于临时 UI；项目名、目录、排序和任务归属都通过原 Host 合同修改。 */
export function ProjectNode({
  snapshot,
  project,
  ...props
}: LogicalProjectsProps & {
  snapshot: ProjectSourceSnapshot;
  project: VirtualProject;
}) {
  const { intl } = useTCodeIntl();
  const msg = (id: string) => intl.formatMessage({ id });
  const directory = useProjectDirectory()!;
  const base = useBaseWorkspaceServices();
  const confirm = useConfirmDialog();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const revealTarget = useTaskRevealTarget();
  const source = snapshot.source;
  const writable = snapshot.online && !snapshot.error && !busy;
  const unavailable =
    project.primaryRootStatus === "missing" || project.primaryRootStatus === "unavailable";
  const tasks = snapshot.tree.tasks.filter(
    (task) => task.projectId === project.id && !task.archived && !task.pinned,
  );
  const unread = snapshot.tree.tasks.some(
    (task) => task.projectId === project.id && !task.archived && task.unreadAt,
  );
  useLayoutEffect(() => {
    if (!revealTarget) return;
    if (
      snapshot.tree.tasks.some(
        (task) => task.projectId === project.id && matchesRevealTask(task, revealTarget),
      )
    ) {
      setOpen(true);
    }
  }, [project.id, revealTarget, snapshot.tree.tasks]);
  const run = async (action: () => Promise<unknown>) => {
    if (!writable) return;
    setBusy(true);
    try {
      await action();
      await directory.refresh(source.key);
      await base.broadcastService.send({ channel: "projects:tree-changed", payload: null });
    } catch {
      toast(msg("project.actionFailed"));
    } finally {
      setBusy(false);
    }
  };
  const reorder = async (targetId: string) => {
    const projects = snapshot.tree.projects
      .filter((item) => !item.deleted)
      .sort((a, b) => a.position - b.position);
    const from = projects.findIndex((item) => item.id === project.id);
    const to = projects.findIndex((item) => item.id === targetId);
    if (from < 0 || to < 0 || projects[to]!.pinned !== project.pinned) return;
    const ids = projects.map((item) => item.id);
    ids.splice(from, 1);
    ids.splice(to, 0, project.id);
    await source.services.projectService!.reorderProjects(ids);
  };
  return (
    <li
      data-project-id={project.id}
      className={draggingOver ? "rounded-lg bg-selected" : "rounded-lg"}
      onDragOver={(event) => {
        if (
          writable &&
          Array.from(event.dataTransfer.types).some(
            (type) => type === PROJECT_DRAG || type === "application/x-tcode-session",
          )
        ) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDraggingOver(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDraggingOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDraggingOver(false);
        if (!writable) return;
        const task = parseWorkbenchSessionDragPayload(event.dataTransfer);
        if (task) {
          const existing = directory.findTask(
            task.workspacePath,
            task.workspaceIdentity,
            task.sessionId,
          );
          if (!existing || existing.source.key !== source.key) {
            toast(msg("project.crossHostMove"));
            return;
          }
          if (existing.task.projectId === project.id) return;
          void run(async () => {
            const missing = !project.roots.some(
              (root) => root.rootPath === existing.task.workspacePath,
            );
            if (
              missing &&
              !(await confirm({
                title: msg("project.addMovedDirectoryTitle"),
                description: intl.formatMessage(
                  { id: "project.addMovedDirectoryDescription" },
                  { path: existing.task.workspacePath },
                ),
                confirmLabel: msg("project.move"),
              }))
            )
              return;
            await source.services.projectService!.moveTask({
              task: {
                workspacePath: existing.task.workspacePath,
                workspaceIdentity: existing.task.workspaceIdentity,
                taskId: existing.task.taskId,
              },
              projectId: project.id,
              ...(missing ? { addMissingRoot: true } : {}),
            });
          });
        } else {
          try {
            const dragged = JSON.parse(event.dataTransfer.getData(PROJECT_DRAG));
            if (dragged.sourceKey !== source.key || typeof dragged.id !== "string") return;
            const projects = snapshot.tree.projects
              .filter((item) => !item.deleted)
              .sort((a, b) => a.position - b.position);
            const from = projects.findIndex((item) => item.id === dragged.id);
            const to = projects.findIndex((item) => item.id === project.id);
            if (from < 0 || to < 0 || projects[from]!.pinned !== project.pinned) return;
            const ids = projects.map((item) => item.id);
            ids.splice(from, 1);
            ids.splice(to, 0, dragged.id);
            void run(() => source.services.projectService!.reorderProjects(ids));
          } catch {
            /* 浏览器的其他拖动内容不属于项目协议，保持原状。 */
          }
        }
      }}
    >
      <div className="group flex min-w-0 items-center gap-1 rounded-lg px-1 py-1 hover:bg-surface-hover">
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          data-project-reveal-toggle=""
          aria-expanded={open}
          aria-label={project.name}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </Button>
        <button
          type="button"
          draggable={writable}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-ui-base"
          title={project.roots.map((root) => root.rootPath).join("\n")}
          onClick={() => setOpen((current) => !current)}
          onDragStart={(event) => {
            event.stopPropagation();
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(
              PROJECT_DRAG,
              JSON.stringify({ sourceKey: source.key, id: project.id }),
            );
          }}
        >
          <Folder className="size-4 shrink-0 text-foreground-subtle" />
          <span className="truncate">{project.name}</span>
          {unread ? (
            <span
              className="size-1.5 shrink-0 rounded-full bg-primary"
              aria-label={msg("project.unread")}
            />
          ) : null}
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!writable || unavailable}
          aria-label={msg("taskList.newThread")}
          title={msg(unavailable ? "project.primaryMissing" : "taskList.newThread")}
          onClick={() => {
            void run(async () => {
              await directory.openProjectDraft(source.key, project.id, props.onCreateTask);
            });
          }}
        >
          <Plus className="size-3.5" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={msg("project.actions")}>
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-[min(26rem,calc(100vw-2rem))]">
            <DropdownMenuItem
              disabled={!writable}
              onSelect={() => directory.editProject(source.key, project.id)}
            >
              {msg("project.edit")}
            </DropdownMenuItem>
            {props.onOpenWorktrees ? (
              <DropdownMenuItem
                disabled={!writable}
                data-testid="project-menu-worktrees"
                onSelect={() => props.onOpenWorktrees?.(project)}
              >
                {msg("git.managedWorktree.menuItem")}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              disabled={!writable}
              onSelect={() => {
                void run(() =>
                  source.services.projectService!.saveProject({
                    id: project.id,
                    pinned: !project.pinned,
                  }),
                );
              }}
            >
              {msg(project.pinned ? "project.unpin" : "project.pin")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!writable}
              onSelect={() => {
                const items = snapshot.tree.projects
                  .filter((item) => !item.deleted && item.pinned === project.pinned)
                  .sort((a, b) => a.position - b.position);
                const previous = items[items.findIndex((item) => item.id === project.id) - 1];
                if (previous) void run(() => reorder(previous.id));
              }}
            >
              {msg("project.moveUp")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!writable}
              onSelect={() => {
                const items = snapshot.tree.projects
                  .filter((item) => !item.deleted && item.pinned === project.pinned)
                  .sort((a, b) => a.position - b.position);
                const next = items[items.findIndex((item) => item.id === project.id) + 1];
                if (next) void run(() => reorder(next.id));
              }}
            >
              {msg("project.moveDown")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {project.roots.map((root) => {
              const showFilesLabel = `${msg("workspaceSidebar.showFileTree")} · ${root.rootPath}`;
              return (
                <DropdownMenuItem
                  key={root.rootPath}
                  disabled={!snapshot.online}
                  onSelect={() => {
                    void directory
                      .navigateWorkspace(
                        source.key,
                        root.rootPath,
                        root.workspaceIdentity ??
                          (source.target
                            ? buildRemoteWorkspaceIdentity(root.rootPath, source.target)
                            : undefined),
                        (target) =>
                          props.onOpenFiles(target.workspacePath, target.workspaceIdentity),
                        { activateWorkspace: false },
                      )
                      .catch(() => toast(msg("project.actionFailed")));
                  }}
                >
                  <FolderOpen className="size-4 shrink-0" />
                  <span className="truncate" title={showFilesLabel}>
                    {showFilesLabel}
                  </span>
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={!writable}
              className="text-destructive"
              onSelect={() => {
                void run(async () => {
                  if (
                    await confirm({
                      title: msg("project.deleteTitle"),
                      description: msg("project.deleteDescription"),
                      confirmLabel: msg("common.delete"),
                      confirmVariant: "destructive",
                    })
                  )
                    await source.services.projectService!.deleteProject(project.id);
                });
              }}
            >
              {msg("common.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {unavailable ? (
        <p role="status" className="px-8 pb-1 text-ui-xs text-destructive">
          {msg("project.primaryMissing")}
        </p>
      ) : null}
      {open ? (
        <>
          {source.key === "local" ? (
            <ManagedWorktreeCreatingRows
              projectId={project.id}
              onOpenProjectDraft={(onReady) => {
                void directory
                  .openProjectDraft(source.key, project.id, (request) => {
                    props.onCreateTask(request);
                    onReady();
                  })
                  .catch(() => toast(msg("project.actionFailed")));
              }}
            />
          ) : null}
          <ProjectTaskList
            {...props}
            snapshot={snapshot}
            tasks={tasks}
            initialVisibleCount={PROJECT_NODE_INITIAL_TASK_COUNT}
          />
        </>
      ) : null}
    </li>
  );
}
