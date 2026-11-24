import { resolveExecutionState, type ModelSelection } from "@tcode/shared";
import {
  submissionModeSchema,
  matchesPermissionModeSelection,
  type PermissionModeSelection,
  type SessionConfigState,
  type SubmissionMode,
} from "@tcode/shared/tcode-protocol-v4";
import type { ModelSelectionView } from "@tcode/services";
import { validateModelSelectionOptions } from "@tcode/provider";
import type { ModelSelectionState } from "@/hooks/useModelSelectionView.js";
import type { TCodeUiError } from "@/lib/tcodeUiError.js";

export interface ComposerSubmissionConfig {
  workMode?: import("@tcode/shared").WorkMode;
  modelSelection: ModelSelection;
  mode: SubmissionMode;
  planEnabled: boolean;
  permissionModeSelection?: PermissionModeSelection;
}
export type ComposerDraftConfig = Partial<SessionConfigState> & {
  permissionModeSelection?: PermissionModeSelection;
};

/**
 * Composer 展示/提交用的选型。
 *
 * 切模后 inputKey 变化时 hook 不会交出上一份 ready View，因此这里拿到的 View
 * 已经是当前草稿的 getView({ selection })。账号套餐重映射可以改 providerId、
 * 保留 modelId——不能再要求两边身份字面相等，否则会把映射结果当成过期 View 丢掉。
 */
export function resolveComposerModelSelection(
  draftSelection: ModelSelection | null | undefined,
  view: Pick<ModelSelectionView, "effectiveSelection" | "selectionIssue"> | null | undefined,
): ModelSelection | undefined {
  if (!view) return draftSelection ?? undefined;
  if (view.effectiveSelection) return view.effectiveSelection;
  // View 已按当前草稿解析但给不出执行选型（账号连接不可用 / provider 找不到等）。
  // 回落未映射草稿会把不可用的套餐 ID 送进 sendText。
  if (view.selectionIssue) return undefined;
  return draftSelection ?? undefined;
}

/** 进行中的回合已冻结 admitted Selection；此时改共享 Session 选型会污染 sidecar。 */
export function shouldAlignSessionModelBeforeSend(phase: string | undefined): boolean {
  return phase !== "running" && phase !== "prewarming";
}

/** 在点击提交的瞬间，把 Composer 意图冻结成本次 Submission 的执行配置。 */
export function createComposerSubmissionConfig(
  composer:
    | {
        mode?: string;
        planEnabled?: boolean;
        modelSelection?: ModelSelection;
        permissionModeSelection?: PermissionModeSelection;
      }
    | null
    | undefined,
  view: ModelSelectionView | null,
  workMode?: import("@tcode/shared").WorkMode,
): ComposerSubmissionConfig | null {
  // 只读子会话和未挂载 Composer 的 SessionPane 不提供草稿；这类场景没有可提交配置，
  // 不能因为渲染提交门禁而读取 undefined 并让整个会话区域崩溃。
  if (!composer) {
    return null;
  }
  const selection = composer.modelSelection;
  const mode = submissionModeSchema.safeParse(composer.mode);
  const model =
    selection &&
    view?.providers
      .find((provider) => provider.providerId === selection.providerId)
      ?.models.find((candidate) => candidate.modelId === selection.modelId);
  if (!mode.success || !selection || !model || !validateModelSelectionOptions(model, selection).ok)
    return null;
  // 不读取 Session 或显示别名；复制所有选择叶子，防止 await 后用户切模改变本次请求。
  return Object.freeze({
    ...(workMode ? { workMode } : {}),
    mode: mode.data === "plan" ? "build" : mode.data,
    planEnabled: resolveExecutionState(composer).planEnabled,
    ...(matchesPermissionModeSelection(composer)
      ? {
          // 同值的新点击也是新意图；保留本次对象身份供accepted精确消费。
          permissionModeSelection: Object.freeze(composer.permissionModeSelection!),
        }
      : {}),
    modelSelection: Object.freeze({
      providerId: selection.providerId,
      modelId: selection.modelId,
      options: Object.freeze({ reasoningLevel: selection.options!.reasoningLevel! }),
    }),
  });
}

/** 与 CLI 旧协议拒绝、restoreWarning 共用的稳定 code；ChatErrorBanner 按它本地化。 */
export const SESSION_MODEL_UNAVAILABLE_ERROR_CODE = "TCODE_RUNTIME_MODEL_UNAVAILABLE";

/** 会话原选择在当前 Registry 视图里解析不出可执行模型的三种原因；档位问题不属于「模型不可用」。 */
const SESSION_MODEL_UNAVAILABLE_ISSUES = new Set<ModelSelectionView["selectionIssue"]>([
  "provider-not-found",
  "model-not-found",
  "account-connection-unavailable",
]);

export interface SessionModelUnavailable {
  /**
   * 关闭指纹 = 失效原因 + 会话原选择身份。用户关闭横幅后，同一选择、同一原因不再重复弹出；
   * 换了选择或原因变化后重新评估。
   */
  key: string;
  error: TCodeUiError;
}

/**
 * 会话常驻模型是否已不在当前 Registry 视图。
 * 直接复用 View 已算好的 selectionIssue（与 draftConfig 清空同源）。
 */
export function resolveSessionModelUnavailable(params: {
  sessionId: string | null;
  modelSelection: ModelSelection | undefined;
  modelSelectionState: ModelSelectionState;
}): SessionModelUnavailable | null {
  const { sessionId, modelSelection, modelSelectionState } = params;
  if (!sessionId || !modelSelection || modelSelectionState.status !== "ready") return null;
  const issue = modelSelectionState.view.selectionIssue;
  if (!issue || !SESSION_MODEL_UNAVAILABLE_ISSUES.has(issue)) return null;
  return {
    key: `${issue}:${modelSelection.providerId}/${modelSelection.modelId}`,
    error: {
      code: SESSION_MODEL_UNAVAILABLE_ERROR_CODE,
      message: `The session model selection is unavailable in the current model registry (${issue}).`,
    },
  };
}
