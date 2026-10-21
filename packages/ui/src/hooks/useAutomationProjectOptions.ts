import { useMemo } from "react";
import type { WorkspacePurpose } from "@tcode/shared";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab, type WorkspaceTabState } from "@/store/tabStore.js";
import { useLocalWorkspaceScopes } from "@/hooks/useLocalWorkspaceScopes.js";
import { useAutomationWorkspaceOptions } from "@/hooks/useAutomationWorkspaceOptions.js";
import { useProjectDirectory } from "@/project-sidebar/index.js";
import {
  isLocalAutomationWorkspaceOption,
  type AutomationWorkspaceOption,
} from "@/settings/automationWorkspaceOptions.js";

interface AutomationProjectOption extends AutomationWorkspaceOption {
  workspacePath: string;
  label: string;
  workspacePurpose?: WorkspacePurpose;
}

export function isRemoteAutomationWorkspace(tab: WorkspaceTabState | undefined): boolean {
  return Boolean(tab?.remoteSessionId || tab?.remoteTarget || tab?.workspaceIdentity);
}

interface AutomationProjectOptionsConfig {
  includeConversationWorkspace?: boolean;
}

function resolveAutomationProjectOptions(
  workspaceTabs: WorkspaceTabState[],
  config: AutomationProjectOptionsConfig = {},
): AutomationProjectOption[] {
  const result: AutomationProjectOption[] = [];
  let conversationWorkspaceIncluded = false;

  for (const tab of workspaceTabs) {
    if (tab.availability === "unavailable-local-directory") continue;

    if (tab.workspacePurpose === "conversation") {
      if (!config.includeConversationWorkspace || conversationWorkspaceIncluded) {
        continue;
      }
      // 历史设置可能残留多个 conversation backing path，但它们都表示同一个
      // “无项目会话”逻辑目标。保留 purpose 而不是依赖 default 文案识别，菜单才能复用
      // 会话侧「不在项目中工作」的固定文案与图标，同时仍只绑定一个 canonical cwd。
      conversationWorkspaceIncluded = true;
      result.push({
        workspacePath: tab.workspacePath,
        label: "default",
        workspacePurpose: "conversation",
      });
      continue;
    }

    result.push({
      workspacePath: tab.workspacePath,
      label: tab.label || workspaceBasename(tab.workspacePath),
    });
  }

  return result;
}

/**
 * 自动化创建读取同一根层项目投影；无项目会话仍使用唯一 canonical 目录。
 * 本轮保留原本仅本机创建的产品边界，远端身份不能交给本机 Host。
 */
export function useAutomationProjectOptions(
  config: AutomationProjectOptionsConfig = {},
): AutomationProjectOption[] {
  const tabs = useTabStore((state) => state.tabs);
  const directory = useProjectDirectory();
  const projects = useAutomationWorkspaceOptions();
  const workspaceTabs = useMemo(() => tabs.filter(isWorkspaceTab), [tabs]);
  const localWorkspaceTabs = useLocalWorkspaceScopes({ workspaceTabs });
  const includeConversationWorkspace = config.includeConversationWorkspace === true;

  return useMemo(() => {
    const legacy = resolveAutomationProjectOptions(localWorkspaceTabs, {
      includeConversationWorkspace,
    });
    if (!directory) return legacy;
    return [
      ...projects.filter(isLocalAutomationWorkspaceOption),
      ...legacy.filter((project) => project.workspacePurpose === "conversation"),
    ];
  }, [directory, includeConversationWorkspace, localWorkspaceTabs, projects]);
}

function workspaceBasename(path: string): string {
  return path.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? path;
}
