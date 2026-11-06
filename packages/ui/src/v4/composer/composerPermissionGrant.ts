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
