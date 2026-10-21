import { useEffect } from "react";
import { getRemoteWorkspaceHostIdentity } from "@tcode/shared";
import type { CreateTaskRequest } from "@/app-shell/types.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";
import {
  clearV4ComposerDraft,
  persistV4ComposerDraft,
  readV4ComposerDraft,
  V4_DRAFT_SCOPE_ROOT,
} from "@/v4/composer/composerDraftStore.js";
import { resolveProjectDraftScope } from "@/lib/composerScope.js";
import { useProjectDirectory } from "./ProjectDirectoryProvider.js";

/**
 * 初次项目归属在编辑器挂载前确定；只有唯一匹配才迁移旧工作区草稿。
 * 用户明确选择的 NULL 不会再次按路径分配，目标草稿已存在时保留其原内容。
 */
export function useInitialProjectDraft(
  workspacePath: string | null,
  workspaceIdentity: string | null,
  onCreateTask: (request: CreateTaskRequest) => void,
): void {
  const directory = useProjectDirectory();
  const unresolved = useTCodeSessionStore((store) => {
    if (!workspacePath) return false;
    const state = store.getWorkspaceState(workspacePath, workspaceIdentity ?? undefined);
    return state.activeTaskId === null && state.draftProjectId === undefined;
  });
  useEffect(() => {
    if (!unresolved || !workspacePath || !directory) return;
    const identity = workspaceIdentity ?? undefined;
    const sourceKey = identity ? getRemoteWorkspaceHostIdentity(identity) : "local";
    const snapshot = directory.snapshots.find((item) => item.source.key === sourceKey);
    if (!snapshot || snapshot.loading) return;
    const candidates = snapshot.error
      ? []
      : snapshot.tree.projects.filter(
          (project) =>
            !project.deleted && project.roots.some((root) => root.rootPath === workspacePath),
        );
    const project = candidates.length === 1 ? candidates[0] : undefined;
    const state = useTCodeSessionStore.getState();
    // 在迁移任何存储之前确认原草稿仍未被用户选择或打开的任务替换。
    const current = state.getWorkspaceState(workspacePath, identity);
    if (current.activeTaskId !== null || current.draftProjectId !== undefined) return;
    let projectId = project?.id ?? null;
    if (projectId) {
      const scope = resolveProjectDraftScope(projectId);
      const legacy = readV4ComposerDraft(workspacePath, identity, V4_DRAFT_SCOPE_ROOT);
      if (legacy && !readV4ComposerDraft(workspacePath, identity, scope)) {
        if (persistV4ComposerDraft(workspacePath, identity, scope, legacy))
          clearV4ComposerDraft(workspacePath, identity, V4_DRAFT_SCOPE_ROOT);
        else projectId = null;
      }
    }
    state.startDraft(workspacePath, undefined, identity, {
      projectId,
      createSource: current.draftCreateSource,
      groupedDraftPlacement: current.groupedDraftTask?.placement,
    });
    const primary = project?.roots.find((root) => root.isPrimary)?.rootPath;
    if (
      projectId &&
      primary &&
      primary !== workspacePath &&
      project?.primaryRootStatus === "available"
    )
      onCreateTask({ projectId });
  }, [directory, onCreateTask, unresolved, workspaceIdentity, workspacePath]);
}
