import { useMemo } from "react";
import type { TCodePluginInfo } from "@tcode/shared";
import { buildPluginMcpServerItems } from "@/settings/pluginManagedResourceGroups.js";
import {
  summarizeToolDefinitions,
  type ToolDefinitionSummary,
} from "@/settings/toolDefinitionBudget.js";
import { useMcpStore } from "@/store/mcpStore.js";
import { useOptionalTabStore } from "@/store/TabStoreProvider.js";

/**
 * 读取某个插件已测得的 MCP 工具定义体量，供插件详情页展示。
 *
 * 体量来自 MCP 设置页加载的运行时状态快照：快照所属工作区必须与当前活动工作区一致，
 * 否则返回 null，不把另一个工作区的连接状态投影到当前页面（与 MCP 设置页的同源判断一致）。
 * 插件未启用、尚未连接或没有任何服务器测得体量时同样返回 null，界面不显示。
 */
export function usePluginToolDefinitionSummary(
  plugin: TCodePluginInfo | undefined,
): ToolDefinitionSummary | null {
  const statusSnapshots = useMcpStore((state) => state.statusSnapshots);
  const storeWorkspacePath = useMcpStore((state) => state.currentProjectPath);
  const storeWorkspaceIdentity = useMcpStore((state) => state.currentWorkspaceIdentity);
  const activeWorkspacePath = useOptionalTabStore((state) => state.activeWorkspacePath);
  const activeWorkspaceIdentity = useOptionalTabStore(
    (state) => state.activeWorkspaceIdentity ?? undefined,
  );
  const activeWorkspaceKey = activeWorkspaceIdentity?.trim() || activeWorkspacePath || "";
  const storeWorkspaceKey = storeWorkspaceIdentity?.trim() || storeWorkspacePath;

  return useMemo(() => {
    if (!plugin || !activeWorkspaceKey || storeWorkspaceKey !== activeWorkspaceKey) {
      return null;
    }

    return summarizeToolDefinitions(buildPluginMcpServerItems([plugin], "", statusSnapshots));
  }, [activeWorkspaceKey, plugin, statusSnapshots, storeWorkspaceKey]);
}
