/**
 * TCode session UI 状态 store
 *
 * 一个 tab 对应一个 workspace，所以聊天相关状态也必须按 workspace 分桶保存。
 * 这样切换标签页时，当前任务、输入中的草稿态和初始化状态才不会互相串台。
 */
import { create } from "zustand";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import { type TCodeSessionStoreState } from "./tcodeSessionStoreTypes.js";
import { getWorkspaceState } from "./tcodeSessionStoreSelectors.js";
import { createNavigationSlice } from "./tcodeSessionStoreNavigation.js";
import { createTaskSlice } from "./tcodeSessionStoreTaskSlice.js";
import { createWorkspaceSlice } from "./tcodeSessionStoreWorkspaceSlice.js";
import { uiMemoryDiagnosticsRegistry } from "@/lib/memoryDiagnostics.js";

export const useTCodeSessionStore = create<TCodeSessionStoreState>()((set, get) => ({
  workspaces: {},
  ...createNavigationSlice(set, get),
  ...createWorkspaceSlice(set),
  ...createTaskSlice(set),
  getWorkspaceState: (workspacePath: string, workspaceIdentity?: string) =>
    getWorkspaceState(get(), workspacePath, workspaceIdentity),
}));

type TCodeSessionStoreE2EBridge = typeof useTCodeSessionStore;

declare global {
  interface Window {
    __tcodeSessionStoreE2E?: TCodeSessionStoreE2EBridge;
  }
}

if (shouldExposeE2EStoreBridge()) {
  // E2E 诊断入口必须由 WDIO 显式打开，不能复用 TCODE_ENV=test，避免产品测试环境暴露可变全局 store。
  window.__tcodeSessionStoreE2E = useTCodeSessionStore;
}

// ────────────────────────────────────────────
// Re-exports: 保持外部 `from '@/store/tcodeSessionStore'` 的导入路径继续工作
// ────────────────────────────────────────────
export * from "./tcodeSessionStoreTypes.js";
export * from "./tcodeSessionStoreSelectors.js";
// Re-export navigation types used externally:
export type {
  TaskNavigationHistory,
  TaskNavEntry,
  WorkspaceNavEntry,
} from "@/lib/taskNavigationHistory.js";

// 内存诊断计数器：workspace 桶全仓无删除路径，先落日志。
uiMemoryDiagnosticsRegistry.register("sessionStore", () => ({
  workspaces: Object.keys(useTCodeSessionStore.getState().workspaces).length,
}));
