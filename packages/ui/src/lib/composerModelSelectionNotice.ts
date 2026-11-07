import type { ModelSelectionView } from "@tcode/services";

/** 草稿里已选的模型或思考档位失效时，输入框要说明的原因。 */
export type ComposerModelSelectionNotice = "reasoning-level-changed" | "model-unavailable";

/**
 * 由目标 Host 对当前草稿的解析结果派生输入框提示，没有失效时返回 null；不另存状态。
 *
 * 原因：受管模型被 Hub 改了档位或删除后，草稿里的选型不再有效，发送按钮因没有可提交的选型而
 * 不可用，用户看到的只是一个没有说明的灰色按钮。档位不静默补全，由用户重新选择。
 * 不提示的情形：草稿没有选择（正常的待选择状态）、账号连接不可用（由登录引导处理）、
 * 档位缺失（切模后由选型入口补全的过渡状态）。
 */
export function resolveComposerModelSelectionNotice(
  view: Pick<ModelSelectionView, "selectionIssue"> | null | undefined,
): ComposerModelSelectionNotice | null {
  switch (view?.selectionIssue) {
    case "reasoning-level-not-supported":
      return "reasoning-level-changed";
    case "provider-not-found":
    case "model-not-found":
      return "model-unavailable";
    default:
      return null;
  }
}
