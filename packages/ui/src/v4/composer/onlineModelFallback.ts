import type { ModelSelection } from "@tcode/shared";
import type { SessionConfigState, SessionModelTransition } from "@tcode/shared/tcode-protocol-v4";

/**
 * 回合内备用模型接手后，决定输入栏草稿要不要改成会话的实际选型。
 *
 * 草稿是下一次提交的模型意图。备用模型接手后会话选型已经变成备用模型，草稿仍停在主模型时，
 * 输入栏显示的不是实际模型，下一次发送还会把会话改回主模型，用户得再等一遍主模型的重试预算。
 *
 * 返回 null 表示保持草稿不变：
 * - 不是回合内备用模型（registry 层 fallback 由新任务草稿的初始化流程处理）；
 * - 权威投影里的会话选型还不是 transition 的目标模型（事件与快照尚未对齐）；
 * - 草稿当前选型不是 transition 的来源模型，说明用户在回合期间另选了模型，这份意图优先。
 *
 * 草稿没有选型时没有可保护的用户意图，直接采用会话的实际选型。
 * 返回值是副本，草稿后续修改思考档位不会回写到会话投影。
 */
export function resolveFallbackDraftSelection(params: {
  transition: SessionModelTransition;
  sessionConfig: Pick<SessionConfigState, "modelSelection"> | null | undefined;
  draftSelection: Pick<ModelSelection, "providerId" | "modelId"> | null | undefined;
}): ModelSelection | null {
  const { transition, sessionConfig, draftSelection } = params;
  if (transition.origin !== "turnFallback") return null;

  const actual = sessionConfig?.modelSelection;
  if (
    !actual ||
    actual.providerId !== transition.to.provider ||
    actual.modelId !== transition.to.model
  ) {
    return null;
  }

  if (
    draftSelection &&
    (draftSelection.providerId !== transition.from.provider ||
      draftSelection.modelId !== transition.from.model)
  ) {
    return null;
  }

  return {
    providerId: actual.providerId,
    modelId: actual.modelId,
    ...(actual.options ? { options: { ...actual.options } } : {}),
  };
}
