import { resolveWorkspaceKey, type RemoteTarget, type WorkspacePurpose } from "@tcode/shared";
import { isWorkspaceTab, isWorkspaceTabReadOnly, type WindowTabState } from "@/store/tabStore.js";
import type { ProjectSourceSnapshot } from "@/project-sidebar/contract.js";
import { resolveComposerHostKey } from "@/lib/composerScope.js";

export interface AutomationWorkspaceOption {
  /** 只表示任务组织归属，不能代替用于服务路由和文件操作的工作区身份。 */
  projectId?: string | null;
  /** 当前项目树的来源，用于区分不同 Host 中名称相同的旧项目 ID。 */
  hostId?: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  remoteTarget?: RemoteTarget;
  label: string;
  workspacePurpose?: WorkspacePurpose;
}

/** Web 根服务也可能属于远端；是否为本机候选不能只根据桌面连接 ID 判断。 */
export function isLocalAutomationWorkspaceOption(option: AutomationWorkspaceOption): boolean {
  return (
    !option.workspaceIdentity?.trim() &&
    !option.remoteSessionId &&
    !option.remoteTarget &&
    (option.hostId === undefined || option.hostId === "local")
  );
}

export function resolveAutomationWorkspaceSelectionKey(
  workspace: Pick<
    AutomationWorkspaceOption,
    "workspacePath" | "workspaceIdentity" | "projectId" | "hostId"
  >,
): string {
  // 同一物理目录可属于多个逻辑项目；旧无项目入口继续保持原 key，不能悄悄改绑项目。
  return workspace.projectId
    ? JSON.stringify([
        "project",
        workspace.hostId ?? resolveComposerHostKey(workspace.workspaceIdentity),
        workspace.projectId,
      ])
    : resolveWorkspaceKey(workspace);
}

export function findAutomationWorkspaceOptionByKey(
  options: readonly AutomationWorkspaceOption[],
  workspaceKey: string | null,
): AutomationWorkspaceOption | undefined {
  return options.find((option) => resolveAutomationWorkspaceSelectionKey(option) === workspaceKey);
}

/**
 * 新建表单的项目选择只能落在当前有效候选中。
 * 候选变化时保留仍有效的选择，否则依次回落到有效默认项目、首个有效项目或 null。
 */
export function reconcileAutomationWorkspaceSelectionKey(
  options: readonly AutomationWorkspaceOption[],
  currentWorkspaceKey: string | null,
  preferredWorkspace?: Pick<
    AutomationWorkspaceOption,
    "workspacePath" | "workspaceIdentity" | "projectId" | "hostId"
  >,
): string | null {
  const current = findAutomationWorkspaceOptionByKey(options, currentWorkspaceKey);
  if (current) return resolveAutomationWorkspaceSelectionKey(current);

  const preferredKey = preferredWorkspace
    ? resolveAutomationWorkspaceSelectionKey(preferredWorkspace)
    : null;
  const preferred = findAutomationWorkspaceOptionByKey(options, preferredKey);
  if (preferred) return resolveAutomationWorkspaceSelectionKey(preferred);

  const first = options[0];
  return first ? resolveAutomationWorkspaceSelectionKey(first) : null;
}

function workspaceLabelFromPath(path: string): string {
  return path.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? path;
}

/**
 * 构建纯项目候选，供不允许“无项目会话”的边界使用。
 * 定时任务表单额外展示的单一“无项目会话”目标由 useAutomationProjectOptions 显式归并；
 * recentProjects、conversation backing 与失效目录不能作为普通项目混入这里。
 */
export function buildAutomationWorkspaceOptions(
  tabs: readonly WindowTabState[],
  snapshots?: readonly ProjectSourceSnapshot[],
): AutomationWorkspaceOption[] {
  // 根层已有项目服务时只消费其投影，不从标签页反向创建另一份“项目列表”。
  // undefined 表示旧载体没有此能力；空数组表示仍在首次加载，不能回退到目录候选。
  if (snapshots !== undefined) {
    return snapshots.flatMap(({ source, tree, online, error }) => {
      if (!online || error) return [];
      return tree.projects.flatMap((project): AutomationWorkspaceOption[] => {
        const primary = project.roots.find((root) => root.isPrimary);
        if (
          project.deleted ||
          !primary ||
          (project.primaryRootStatus && project.primaryRootStatus !== "available")
        )
          return [];
        const workspaceIdentity = primary.workspaceIdentity;
        // 远端只读列表不为全部目录提前建连，也不能借用同 Host 另一目录的 attachment。
        if (source.key !== "local" && !workspaceIdentity) return [];
        const tab = tabs.find(
          (entry) =>
            isWorkspaceTab(entry) &&
            entry.workspacePath === primary.rootPath &&
            resolveWorkspaceKey(entry) ===
              resolveWorkspaceKey({ workspacePath: primary.rootPath, workspaceIdentity }),
        );
        if (tab && isWorkspaceTabReadOnly(tab)) return [];
        if (source.remoteSessionId && (!tab || !isWorkspaceTab(tab) || !tab.remoteSessionId))
          return [];
        return [
          {
            projectId: project.id,
            hostId: source.key,
            workspacePath: primary.rootPath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            ...(tab && isWorkspaceTab(tab) && tab.remoteSessionId
              ? { remoteSessionId: tab.remoteSessionId }
              : {}),
            ...(source.target ? { remoteTarget: source.target } : {}),
            label: project.name,
          },
        ];
      });
    });
  }
  const byKey = new Map<string, AutomationWorkspaceOption>();
  for (const tab of tabs) {
    if (
      !isWorkspaceTab(tab) ||
      tab.workspacePurpose === "conversation" ||
      isWorkspaceTabReadOnly(tab)
    ) {
      continue;
    }
    const key = resolveWorkspaceKey({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity,
    });
    if (byKey.has(key)) continue;
    byKey.set(key, {
      workspacePath: tab.workspacePath,
      ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
      ...(tab.remoteSessionId ? { remoteSessionId: tab.remoteSessionId } : {}),
      ...(tab.remoteTarget ? { remoteTarget: tab.remoteTarget } : {}),
      label: tab.label || workspaceLabelFromPath(tab.workspacePath),
    });
  }
  return [...byKey.values()];
}
