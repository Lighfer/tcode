import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { cn } from "@/components/lib/utils.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { ManagedWorktreeInventoryTask } from "./contract.js";

export function WorktreeStatusBadge({
  tone,
  children,
  testId,
}: {
  tone: "neutral" | "warning" | "destructive";
  children: string;
  testId?: string;
}) {
  return (
    <Badge
      data-testid={testId}
      className={cn(
        "h-5 rounded-md px-1.5 text-ui-xs font-medium",
        tone === "warning" && "bg-warning-surface text-warning-surface-foreground",
        tone === "destructive" && "bg-destructive-surface text-destructive-surface-foreground",
        tone === "neutral" && "bg-tag text-foreground-subtle",
      )}
    >
      {children}
    </Badge>
  );
}

export function WorktreeTaskActions({
  tasks,
  onOpen,
}: {
  tasks: ManagedWorktreeInventoryTask[];
  onOpen(task: ManagedWorktreeInventoryTask): void;
}) {
  const { intl } = useTCodeIntl();
  const msg = (id: string) => intl.formatMessage({ id: `git.managedWorktree.manage.${id}` });
  if (tasks.length === 0) {
    return null;
  }
  const buttonProps: ComponentProps<typeof Button> = {
    type: "button",
    variant: "outline",
    size: "sm",
    className: "rounded-lg",
  };
  if (tasks.length === 1) {
    const [task] = tasks;
    return (
      <ControlHintTooltip title={task?.title || msg("untitledTask")}>
        <Button
          {...buttonProps}
          data-testid="managed-worktree-open-task"
          onClick={() => task && onOpen(task)}
        >
          {msg("openTask")}
        </Button>
      </ControlHintTooltip>
    );
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button {...buttonProps} data-testid="managed-worktree-open-task">
          {msg("openTask")}
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-80">
        {tasks.map((item) => (
          <DropdownMenuItem
            key={`${item.workspacePath}:${item.taskId}`}
            data-testid="managed-worktree-task-item"
            onSelect={() => onOpen(item)}
          >
            <span className="min-w-0 flex-1 break-words">{item.title || msg("untitledTask")}</span>
            {item.archived ? (
              <span className="shrink-0 text-ui-sm text-foreground-subtlest">
                {msg("archived")}
              </span>
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
