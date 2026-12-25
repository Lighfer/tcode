import { completeNewModelSelection } from "@tcode/provider";
import type { ModelSelection } from "@tcode/shared/model-selection";
import type { ModelSelectionView } from "@tcode/services";
import { resolveProjectDraftScope } from "@/lib/composerScope.js";
import {
  isSelectionInView,
  readComposerRecent,
  resolveDraftInitialModelSelection,
} from "@/lib/composerRecent.js";
import { logger } from "@/logger.js";
import {
  persistV4ComposerDraft,
  readV4ComposerDraft,
  V4_DRAFT_SCOPE_ROOT,
  type V4ComposerDraft,
} from "@/v4/composer/composerDraftStore.js";

function isBlankNewTaskDraft(draft: V4ComposerDraft): boolean {
  return !draft.text.trim() && !draft.editorStateJson && !draft.mention;
}

/**
 * 仅在空白新任务初始化时补齐同模型的最高可用档位；不改 Recent、不换模型。
 * 模型或 Provider 已不在目录时保留原选择身份，让公共 View 给出明确空态。
 */
function completeRecentReasoningLevel(
  view: ModelSelectionView,
  recent: ModelSelection,
): ModelSelection {
  if (isSelectionInView(view, recent)) return recent;
  const completed = completeNewModelSelection(view, {
    providerId: recent.providerId,
    modelId: recent.modelId,
  });
  if (!completed) return recent;
  logger.debug("[new-task-draft] Recent 思考档位失效，补同模型最高档", {
    providerId: recent.providerId,
    modelId: recent.modelId,
    from: recent.options?.reasoningLevel ?? null,
    to: completed.options?.reasoningLevel ?? null,
  });
  return completed;
}

/**
 * 普通新任务与首次分享导入共用初始化；保留 Recent 原意图，由公共 View 解析有效选择。
 * 空白新任务可把失效档位补成同模型最高可用档；已有文字/结构化草稿沿用原选择。
 */
export function initializeNewTaskDraft(
  draft: V4ComposerDraft,
  workspacePath: string,
  workspaceIdentity: string | undefined,
  view: ModelSelectionView,
  projectId?: string | null,
): V4ComposerDraft {
  const recent = readComposerRecent(workspacePath, workspaceIdentity, undefined, projectId);
  const recentSelection = recent?.modelSelection;
  return {
    ...draft,
    initializeFromNewTask: undefined,
    mode: recent?.mode === "plan" ? "build" : (recent?.mode ?? "build"),
    planEnabled: false,
    modelSelection:
      (recentSelection
        ? isBlankNewTaskDraft(draft)
          ? completeRecentReasoningLevel(view, recentSelection)
          : recentSelection
        : undefined) ??
      resolveDraftInitialModelSelection(view, null).selection ??
      undefined,
  };
}

/** 在激活首次导入的 Session 前调用；不依赖模型可执行，也不把原新任务正文带入分享。 */
export function seedImportedSessionDraft(result: {
  workspacePath: string;
  workspaceIdentity?: string;
  sessionId: string;
  reused: boolean;
  projectId?: string | null;
}): void {
  const { workspacePath, workspaceIdentity, sessionId, reused } = result;
  if (reused || readV4ComposerDraft(workspacePath, workspaceIdentity, sessionId)) return;
  const root = readV4ComposerDraft(
    workspacePath,
    workspaceIdentity,
    result.projectId ? resolveProjectDraftScope(result.projectId) : V4_DRAFT_SCOPE_ROOT,
  );
  // 导入已创建真实 Session，旧初始化把空 snapshot 当成确定选择，跳过了新任务规则。
  // 显式标记首次导入来源，而非按“会话没模型”猜测；Root 的明确空选择也必须保留。
  persistV4ComposerDraft(
    workspacePath,
    workspaceIdentity,
    sessionId,
    root?.mode
      ? {
          text: "",
          mode: root.mode,
          planEnabled: root.planEnabled ?? false,
          modelSelection: root.modelSelection,
        }
      : { text: "", initializeFromNewTask: true },
  );
}
