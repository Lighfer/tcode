import type { ShareEntry } from "../api/types.js";

export type ShareLifecycleStatus = "active" | "revoked" | "expired";

/** 统一推导管理台分享列表的状态标签与筛选口径：已过期优先于已撤销。 */
export function resolveShareLifecycleStatus(
  share: Pick<ShareEntry, "expiresAt" | "revokedAt">,
  now: number,
): ShareLifecycleStatus {
  if (share.expiresAt <= now) return "expired";
  if (share.revokedAt !== null) return "revoked";
  return "active";
}
