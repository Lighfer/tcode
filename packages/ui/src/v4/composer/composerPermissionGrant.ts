import type { V4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
import type { SessionConfigState } from "@tcode/shared/tcode-protocol-v4";
import { matchesPermissionModeSelection } from "@tcode/shared/tcode-protocol-v4";

/** 未显式改选的草稿只能随当前有效快照收紧；快照本身不制造用户选择。 */
export function reconcileComposerPermissionMode(
  draft: V4ComposerDraft,
  config: Partial<SessionConfigState>,
): V4ComposerDraft {
  if (matchesPermissionModeSelection(draft)) return draft;
  const mode =
    config.mode === "build" && (draft.mode === "yolo" || draft.mode === "edit")
      ? "build"
      : config.mode === "guarded" && draft.mode === "yolo"
        ? "guarded"
        : draft.mode;
  const planEnabled = Boolean(draft.planEnabled || config.planEnabled);
  if (mode === draft.mode && planEnabled === Boolean(draft.planEnabled)) return draft;
  return { ...draft, mode, planEnabled, permissionModeSelection: undefined };
}

/**
 * 输入框里「完全访问权限」是否是待发送的一次性选择。
 *
 * 从批准菜单选择会产生与当前权限、计划状态配对的选择，随下一次提交冻结，accepted 后被消费，
 * 草稿再按会话配置收紧（见 `reconcileComposerPermissionMode`），所以只对紧随的一条消息生效；
 * 权限卡片授予的完全访问没有配对选择，由会话配置承载，不是一次性的。
 * 界面据此显示「仅下一条」标记，见 composerApprovalAndPlan.spec.md「完全访问权限的作用范围」。
 */
export function isOneShotFullAccessPending(config: {
  mode?: string;
  planEnabled?: boolean;
  permissionModeSelection?: unknown;
}): boolean {
  return config.mode === "yolo" && matchesPermissionModeSelection(config);
}

/** 只消费明确审批事实；重复快照不能把用户后来改回的权限再刷成 yolo。 */
export function applyComposerPermissionGrant(
  draft: V4ComposerDraft,
  grant: SessionConfigState["permissionGrant"],
): V4ComposerDraft {
  if (!grant || draft.lastPermissionGrantId === grant.interactionId) return draft;
  return {
    ...draft,
    mode: "yolo",
    permissionModeSelection: undefined,
    permissionStateVersion: 2,
    lastPermissionGrantId: grant.interactionId,
  };
}
