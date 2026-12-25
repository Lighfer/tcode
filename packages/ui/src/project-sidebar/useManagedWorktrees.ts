// 受管 worktree 管理弹窗的数据 hook（docs/git/worktree.md §3.6）。
// 唯一事实源是 Host 的设备级 inventory 列表；这里按项目过滤并只保存展示投影，不缓存、不合并。
import { useCallback, useEffect, useRef, useState } from "react";
import type { IServiceAccessor } from "@tcode/services";
import type {
  IManagedWorktreeInventoryService,
  ManagedWorktreeEntry,
  ManagedWorktreeGroup,
  ManagedWorktreeInventoryEntry,
} from "@/project-sidebar/contract.js";
import { useOptionalBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";

type ServicesWithWorktreeInventory = IServiceAccessor & {
  readonly managedWorktreeInventoryService?: IManagedWorktreeInventoryService;
};

/**
 * worktree 只存在于本机 Host：当前 tab 是远端时 useServices() 指向远端，
 * 所以固定从 base services 读取；手机与旧 Host 缺省时返回 undefined，入口不显示。
 */
export function useManagedWorktreeService(): IManagedWorktreeInventoryService | undefined {
  const services = useOptionalBaseWorkspaceServices() as ServicesWithWorktreeInventory | null;
  return services?.managedWorktreeInventoryService;
}

export interface ManagedWorktreeListState {
  /** null = 尚未成功读取过。重新读取期间保留上一次结果，避免列表闪空。 */
  groups: ManagedWorktreeGroup[] | null;
  loading: boolean;
  /** 最近一次读取失败的诊断信息；成功读取后清空。 */
  error: string | null;
}

function toManagedWorktreeEntry(entry: ManagedWorktreeInventoryEntry): ManagedWorktreeEntry | null {
  if (!entry.sourceRoot) return null;
  return {
    ...entry,
    sourceRoot: entry.sourceRoot,
    tasks: entry.tasks.map((task) => ({
      taskId: task.taskId,
      workspacePath: task.workspacePath,
      title: task.title,
      archived: task.archived,
    })),
  };
}

export function useManagedWorktreeList(
  service: IManagedWorktreeInventoryService,
  projectId: string,
) {
  const [state, setState] = useState<ManagedWorktreeListState>({
    groups: null,
    loading: true,
    error: null,
  });
  // 删除、移除记录后都会重新读取；只采纳最后一次请求的结果，迟到的旧结果丢弃。
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const current = ++sequence.current;
    setState((previous) => ({ ...previous, loading: true, error: null }));
    try {
      const entries = await service.listWorktrees();
      if (current !== sequence.current) return;
      const groups = new Map<string, ManagedWorktreeGroup>();
      for (const entry of entries) {
        if (entry.project?.id !== projectId) continue;
        const worktree = toManagedWorktreeEntry(entry);
        if (!worktree || !entry.sourceRoot) continue;
        const group = groups.get(entry.sourceRoot);
        if (group) group.worktrees.push(worktree);
        else groups.set(entry.sourceRoot, { sourceRoot: entry.sourceRoot, worktrees: [worktree] });
      }
      setState({ groups: [...groups.values()], loading: false, error: null });
    } catch (cause) {
      if (current !== sequence.current) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      logger.warn("[managed-worktree] 读取 worktree 列表失败", { projectId, error: message });
      setState((previous) => ({ ...previous, loading: false, error: message }));
    }
  }, [service, projectId]);

  useEffect(() => {
    void reload();
    const subscription = service.onDidChangeWorktrees(() => {
      void reload();
    });
    return () => {
      // 弹窗关闭后不再写入已卸载组件的状态。
      sequence.current += 1;
      subscription.dispose();
    };
  }, [reload, service]);

  return { ...state, reload };
}
