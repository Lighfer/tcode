import { Anchor, Blocks, Bot, Cable, LayoutDashboard, Terminal, WandSparkles } from "lucide-react";
import { PLUGIN_DATA_SYNC_MAX_ITEM_BYTES, SKILL_DATA_SYNC_MAX_ITEM_BYTES } from "@tcode/shared";
import {
  refreshSlashCommandsAfterRemotePluginSync,
  refreshWorkspacePluginCapabilitiesAfterRemoteSync,
} from "@/lib/remotePluginSyncRefresh.js";
import { refreshSharedSkillStoreForWorkspace } from "@/lib/skillStoreRefresh.js";
import {
  invalidateDeferredDraftSessionForRuntimeChange,
  invalidateDeferredDraftSessionForSkillChange,
} from "@/lib/tcodeDraftSkillInvalidation.js";
import { refreshLoadedSubagentsStoreForWorkspace } from "@/store/subagentsStore.js";
import { useMcpStore } from "@/store/mcpStore.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import type { DataSyncAfterPushContext, DataSyncCategoryAdapter } from "../contract.js";
export type { DataSyncAfterPushContext, DataSyncCategoryAdapter } from "../contract.js";
import { bindUserConfigSyncCategory } from "./categoryService.js";
import { createPluginCategoryDataSyncService } from "./pluginCategorySync.js";
export const DATA_SYNC_OVERVIEW_ICON = LayoutDashboard;
function tabsOnTarget(context: DataSyncAfterPushContext): WorkspaceTabState[] {
  const targetId =
    context.targetRemoteSessionId === undefined
      ? context.remoteSessionId
      : context.targetRemoteSessionId;
  return (context.workspaceTabs ?? []).filter((tab) =>
    targetId
      ? tab.remoteSessionId === targetId
      : !tab.remoteSessionId && !tab.remoteTarget && !tab.workspaceIdentity?.trim(),
  );
}
async function refreshSkills(context: DataSyncAfterPushContext): Promise<void> {
  for (const tab of tabsOnTarget(context)) {
    await invalidateDeferredDraftSessionForSkillChange({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity,
      tcodeSessionService: context.targetServices.tcodeSessionService,
      reason: "data-sync-skills",
    });
    await refreshSharedSkillStoreForWorkspace({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity,
      skillsService: context.targetServices.skillsService,
    });
  }
}
async function refreshPlugins(context: DataSyncAfterPushContext): Promise<void> {
  for (const tab of tabsOnTarget(context))
    await refreshWorkspacePluginCapabilitiesAfterRemoteSync({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity,
      reason: "data-sync-plugins",
      skillsService: context.targetServices.skillsService,
      commandsService: context.targetServices.commandsService,
      mcpSyncService: context.targetServices.mcpSyncService,
      tcodeAgentService: context.targetServices.tcodeAgentService,
      tcodeSessionService: context.targetServices.tcodeSessionService,
    });
}
async function refreshMcp(context: DataSyncAfterPushContext): Promise<void> {
  for (const tab of tabsOnTarget(context)) {
    const state = useMcpStore.getState();
    if (
      state.currentProjectPath === tab.workspacePath &&
      (state.currentWorkspaceIdentity?.trim() || "") === (tab.workspaceIdentity?.trim() || "")
    )
      await state.ensureLoadedForWorkspace(
        tab.workspacePath,
        context.targetServices.mcpSyncService,
        tab.workspaceIdentity ?? undefined,
      );
  }
}
async function refreshSubagents(context: DataSyncAfterPushContext): Promise<void> {
  for (const tab of tabsOnTarget(context))
    await refreshLoadedSubagentsStoreForWorkspace({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity,
      subagentsService: context.targetServices.subagentsService,
    });
}
async function refreshCommands(context: DataSyncAfterPushContext): Promise<void> {
  for (const tab of tabsOnTarget(context))
    await refreshSlashCommandsAfterRemotePluginSync({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity?.trim() || null,
      commandsService: context.targetServices.commandsService,
      reason: "data-sync-commands",
    });
}
async function refreshHooks(context: DataSyncAfterPushContext): Promise<void> {
  for (const tab of tabsOnTarget(context))
    await invalidateDeferredDraftSessionForRuntimeChange({
      workspacePath: tab.workspacePath,
      workspaceIdentity: tab.workspaceIdentity,
      tcodeSessionService: context.targetServices.tcodeSessionService,
      logScope: "hooks",
      reason: "data-sync-hooks",
    });
}

/** 六类写能力明确注册；模型不在此数组，不参与勾选或全部导入。 */
export const DATA_SYNC_CATEGORIES: readonly DataSyncCategoryAdapter[] = [
  {
    id: "subagents",
    icon: Bot,
    getService: (services) => bindUserConfigSyncCategory(services, "subagents"),
    afterPush: refreshSubagents,
  },
  {
    id: "plugins",
    icon: Blocks,
    getService: (services, control) => createPluginCategoryDataSyncService(services, control),
    maxBatchBytes: PLUGIN_DATA_SYNC_MAX_ITEM_BYTES,
    afterPush: refreshPlugins,
  },
  {
    id: "mcp",
    icon: Cable,
    getService: (services) => bindUserConfigSyncCategory(services, "mcp"),
    afterPush: refreshMcp,
  },
  {
    id: "skills",
    icon: WandSparkles,
    getService: (services) => bindUserConfigSyncCategory(services, "skills"),
    maxBatchBytes: SKILL_DATA_SYNC_MAX_ITEM_BYTES,
    afterPush: refreshSkills,
  },
  {
    id: "commands",
    icon: Terminal,
    getService: (services) => bindUserConfigSyncCategory(services, "commands"),
    afterPush: refreshCommands,
  },
  {
    id: "hooks",
    icon: Anchor,
    getService: (services) => bindUserConfigSyncCategory(services, "hooks"),
    afterPush: refreshHooks,
  },
];
