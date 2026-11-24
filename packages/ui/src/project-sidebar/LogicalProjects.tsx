import { useState } from "react";
import { Cloud, Plus } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { ManagedWorktreesDialog } from "./ManagedWorktreesDialog.js";
import { ProjectNode } from "./ProjectNode.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";
import { useManagedWorktreeService } from "./useManagedWorktrees.js";
import type { LogicalProjectsProps, VirtualProject } from "./contract.js";
export type { LogicalProjectsProps } from "./contract.js";

/** 当前本地与已接入远端使用相同项目容器；不支持新合同的旧远端保留原侧栏入口。 */
export function LogicalProjects(props: LogicalProjectsProps) {
  const directory = useProjectDirectory();
  const { intl } = useTCodeIntl();
  const [worktreeProject, setWorktreeProject] = useState<VirtualProject | null>(null);
  const managedWorktreeService = useManagedWorktreeService();
  // 入口条件：桌面、Host 提供服务；是否 Git 仓库交给弹窗空状态表达。
  const canManageWorktrees = Boolean(managedWorktreeService && props.isDesktop);
  if (!directory) return null;
  return (
    <div className="min-w-0 space-y-2" data-testid="logical-projects">
      {directory.snapshots.map((snapshot) => (
        <div key={snapshot.source.key}>
          {snapshot.source.key !== "local" ? (
            <div className="flex items-center gap-2 px-2 text-ui-xs text-foreground-subtle">
              <Cloud className="size-3.5" />
              <span className="min-w-0 flex-1 truncate">{snapshot.source.label}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={intl.formatMessage({ id: "project.create" })}
                disabled={!snapshot.online || Boolean(snapshot.error)}
                onClick={() => directory.editProject(snapshot.source.key)}
              >
                <Plus className="size-3" />
              </Button>
            </div>
          ) : null}
          {snapshot.error ? (
            <div
              role="alert"
              className="flex items-center gap-2 px-3 py-1 text-ui-xs text-destructive"
            >
              <span className="min-w-0 flex-1">
                {intl.formatMessage({ id: "project.loadFailed" })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void directory.refresh(snapshot.source.key);
                }}
              >
                {intl.formatMessage({ id: "common.retry" })}
              </Button>
            </div>
          ) : null}
          {!snapshot.online ? (
            <p className="px-3 text-ui-xs text-foreground-subtle">
              {intl.formatMessage({ id: "project.offline" })}
            </p>
          ) : null}
          <ul className="space-y-2">
            {snapshot.tree.projects
              .filter((project) => !project.deleted)
              .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.position - b.position)
              .map((project) => (
                <ProjectNode
                  key={project.id}
                  {...props}
                  onOpenWorktrees={
                    canManageWorktrees && snapshot.source.key === "local"
                      ? setWorktreeProject
                      : undefined
                  }
                  snapshot={snapshot}
                  project={project}
                />
              ))}
          </ul>
        </div>
      ))}
      {worktreeProject && managedWorktreeService ? (
        <ManagedWorktreesDialog
          key={`${worktreeProject.hostId}:${worktreeProject.id}`}
          project={worktreeProject}
          service={managedWorktreeService}
          onClose={() => setWorktreeProject(null)}
          onOpenTask={props.onSelectTask}
        />
      ) : null}
    </div>
  );
}
