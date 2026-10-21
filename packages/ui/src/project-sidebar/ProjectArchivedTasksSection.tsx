import { useMemo, useState } from "react";
import { ArchiveX, ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { toast } from "@/components/ui/toast.js";
import { deleteArchivedTaskSelection } from "@/lib/archivedTaskDeletion.js";
import { removeTaskFromTaskCaches, syncTaskMetaToTaskCaches } from "@/lib/taskListMetaSync.js";
import { DeleteAllArchivedTasksButton } from "@/DeleteAllArchivedTasksButton.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { projectTaskKey, selectArchiveProjectGroups, type ArchiveProjectGroup } from "./view.js";

/** 归档组默认折叠，组身份使用所属 Host 和持久项目 ID，目录与项目名只作展示。 */
function ArchiveGroup({
  group,
  activeTaskId,
  activeWorkspaceKey,
  onSelectTask,
  sortBy,
}: {
  group: ArchiveProjectGroup;
  activeTaskId: string | null;
  activeWorkspaceKey: string;
  sortBy: "created" | "updated";
  onSelectTask(path: string, taskId: string, identity?: string): void;
}) {
  const directory = useProjectDirectory()!;
  const { intl } = useTCodeIntl();
  const msg = (id: string) => intl.formatMessage({ id });
  const confirm = useConfirmDialog();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const { snapshot, project } = group;
  const writable = snapshot.online && !snapshot.error && !busy;
  const name = project
    ? `${project.name}${project.deleted ? ` (${msg("project.deleted")})` : ""}`
    : msg("project.unclassified");
  const tasks = [...group.tasks].sort((a, b) =>
    sortBy === "created"
      ? b.createdAt - a.createdAt || b.taskId.localeCompare(a.taskId)
      : b.updatedAt - a.updatedAt || b.taskId.localeCompare(a.taskId),
  );
  const deleteSelection = async (selected: typeof tasks) => {
    if (!writable) return;
    if (
      !(await confirm({
        title: intl.formatMessage(
          { id: "taskList.deleteAllArchivedTitle" },
          { count: selected.length },
        ),
        description: msg("confirmDialog.archivedTaskDeleteDescription"),
        confirmLabel: msg("common.delete"),
        confirmVariant: "destructive",
      }))
    )
      return;
    setBusy(true);
    setResult("");
    try {
      const byWorkspace = new Map<string, typeof tasks>();
      for (const task of selected) {
        const key = task.workspaceIdentity?.trim() || task.workspacePath;
        const bucket = byWorkspace.get(key) ?? [];
        bucket.push(task);
        byWorkspace.set(key, bucket);
      }
      // 直接冻结本项目选中的任务 ID，不能重新查询同 cwd 的其他项目并扩大删除范围。
      const selection = {
        count: selected.length,
        unavailableWorkspaces: [],
        groups: await Promise.all(
          [...byWorkspace.values()].map(async (items) => ({
            workspace: {
              workspacePath: items[0]!.workspacePath,
              workspaceIdentity: items[0]!.workspaceIdentity,
              label: name,
              service: await directory.prepareTaskService(snapshot.source.key, items[0]!),
            },
            targets: items.map((task) => ({
              workspacePath: task.workspacePath,
              workspaceIdentity: task.workspaceIdentity,
              taskId: task.taskId,
            })),
          })),
        ),
      };
      const deleted = await deleteArchivedTaskSelection(selection, removeTaskFromTaskCaches);
      setResult(
        intl.formatMessage(
          { id: "taskList.deleteAllArchivedResult" },
          {
            deleted: deleted.deleted,
            skipped: deleted.skipped,
            failed: deleted.failed,
          },
        ),
      );
      await directory.refresh(snapshot.source.key);
    } catch {
      setResult(msg("taskList.deleteAllArchivedError"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section data-archive-project-key={group.key} className="min-w-0 rounded-lg">
      <div className="flex items-center gap-1 px-1 py-1">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left text-ui-base hover:bg-surface-hover"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? (
            <ChevronDown className="size-3.5 shrink-0" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate" title={name}>
            {name}
          </span>
          <span className="text-ui-xs text-foreground-subtle">{tasks.length}</span>
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={msg("taskList.deleteAllArchived")}
          disabled={!writable}
          onClick={() => {
            void deleteSelection(tasks);
          }}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      {snapshot.source.remoteSessionId ? (
        <p className="truncate px-7 text-ui-xs text-foreground-subtlest">{snapshot.source.label}</p>
      ) : null}
      {result ? (
        <p role="status" className="break-words px-3 text-ui-xs text-foreground-subtle">
          {result}
        </p>
      ) : null}
      {open ? (
        <ul className="space-y-1">
          {tasks.slice(0, limit).map((task) => (
            <li
              key={projectTaskKey(task)}
              className={`flex min-w-0 items-center gap-1 rounded-lg pl-7 pr-1 py-1 ${
                task.taskId === activeTaskId &&
                (task.workspaceIdentity?.trim() || task.workspacePath) === activeWorkspaceKey
                  ? "bg-selected"
                  : "hover:bg-surface-hover"
              }`}
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() =>
                  onSelectTask(task.workspacePath, task.taskId, task.workspaceIdentity)
                }
              >
                <span className="block truncate text-ui-base">
                  {task.title || msg("taskList.untitled")}
                </span>
                <span
                  className="block truncate text-ui-xs text-foreground-subtlest"
                  title={task.workspacePath}
                >
                  {task.workspacePath}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!writable}
                aria-label={msg("taskList.unarchive")}
                onClick={() => {
                  setBusy(true);
                  void directory
                    .prepareTaskService(snapshot.source.key, task)
                    .then((service) =>
                      service.unarchiveTask({
                        workspacePath: task.workspacePath,
                        workspaceIdentity: task.workspaceIdentity,
                        taskId: task.taskId,
                      }),
                    )
                    .then(async (meta) => {
                      syncTaskMetaToTaskCaches({
                        workspacePath: task.workspacePath,
                        workspaceIdentity: task.workspaceIdentity,
                        task: meta,
                        membership: { pinned: false, archived: false },
                      });
                      await directory.refresh(snapshot.source.key);
                    })
                    .catch(() => toast(msg("project.taskActionFailed")))
                    .finally(() => setBusy(false));
                }}
              >
                <ArchiveX className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!writable}
                aria-label={msg("taskList.delete")}
                onClick={() => {
                  void deleteSelection([task]);
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {open && tasks.length > limit ? (
        <Button
          variant="ghost"
          size="sm"
          className="ml-6"
          onClick={() => setLimit((value) => value + 20)}
        >
          {msg("taskList.showMore")}
        </Button>
      ) : null}
    </section>
  );
}

export function ProjectArchivedTasksSection({
  activeWorkspacePath,
  activeWorkspaceIdentity,
  activeTaskId,
  sortBy,
  actionsContainer,
  onSelectTask,
}: {
  activeWorkspacePath: string;
  activeWorkspaceIdentity?: string;
  activeTaskId: string | null;
  sortBy: "created" | "updated";
  actionsContainer?: HTMLElement | null;
  onSelectTask(path: string, taskId: string, identity?: string): void;
}) {
  const directory = useProjectDirectory();
  const { intl } = useTCodeIntl();
  const groups = useMemo(
    () => selectArchiveProjectGroups(directory?.snapshots ?? []),
    [directory?.snapshots],
  );
  const workspaces = useMemo(() => {
    const byKey = new Map<
      string,
      {
        workspacePath: string;
        workspaceIdentity?: string;
        label: string;
        service?: ArchiveProjectGroup["snapshot"]["source"]["services"]["tcodeTaskService"];
      }
    >();
    for (const { snapshot, tasks } of groups)
      for (const task of tasks)
        byKey.set(
          JSON.stringify([
            snapshot.source.key,
            task.workspaceIdentity?.trim() || task.workspacePath,
          ]),
          {
            workspacePath: task.workspacePath,
            workspaceIdentity: task.workspaceIdentity,
            label: task.workspacePath,
            service:
              snapshot.online && !snapshot.error
                ? snapshot.source.services.tcodeTaskService
                : undefined,
          },
        );
    return [...byKey.values()];
  }, [groups]);
  if (!directory) return null;
  const count = groups.reduce((sum, group) => sum + group.tasks.length, 0);
  return (
    <div className="space-y-2" data-testid="project-archived-tasks">
      <DeleteAllArchivedTasksButton
        workspaces={workspaces}
        count={count}
        disabled={!count}
        actionsContainer={actionsContainer}
        onDeleted={removeTaskFromTaskCaches}
        onRefresh={directory.refresh}
      />
      {!count ? (
        <p className="px-3 py-2 text-ui-base text-foreground-subtle">
          {intl.formatMessage({ id: "taskList.noArchivedTasks" })}
        </p>
      ) : null}
      {groups.map((group) => (
        <ArchiveGroup
          key={group.key}
          group={group}
          activeTaskId={activeTaskId}
          activeWorkspaceKey={activeWorkspaceIdentity?.trim() || activeWorkspacePath}
          onSelectTask={onSelectTask}
          sortBy={sortBy}
        />
      ))}
    </div>
  );
}
