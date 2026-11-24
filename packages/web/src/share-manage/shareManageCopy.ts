import type { ConversationShareAccessMode, ConversationShareManagedItem } from "@tcode/shared";
import type { ConversationShareLandingLocale } from "../share/ConversationShareLandingPage.js";

export type ShareVisibility = "private" | "link";
export type ShareImportPermission = "readonly" | "importable";
export type ShareManageConfirmAction =
  | { kind: "make_public"; item: ConversationShareManagedItem }
  | { kind: "revoke"; item: ConversationShareManagedItem }
  | { kind: "delete"; item: ConversationShareManagedItem };

export interface ShareManageCopy {
  brand: string;
  pageTitle: string;
  loginTitle: string;
  loginDescription: string;
  emptyTitle: string;
  emptyDescription: string;
  statusActive: string;
  statusRevoked: string;
  createdAt: string;
  expiresAt: string;
  visibilityLabel: string;
  visibilityPrivate: string;
  visibilityLink: string;
  importLabel: string;
  importReadonly: string;
  importImportable: string;
  expiryLabel: string;
  remainingDay: string;
  remainingDays: string;
  remainingHour: string;
  remainingHours: string;
  remainingLessThanHour: string;
  more: string;
  hour: string;
  hours: string;
  day: string;
  days: string;
  copyLink: string;
  copied: string;
  open: string;
  revoke: string;
  restore: string;
  remove: string;
  loadMore: string;
  loadingMore: string;
  cancel: string;
  makePublicTitle: string;
  makePublicDescription: string;
  makePublicConfirm: string;
  revokeTitle: string;
  revokeDescription: string;
  removeTitle: string;
  removeDescription: string;
  rowFailed: string;
  rowRateLimited: string;
  rowRemovedNotice: string;
  loadMoreFailed: string;
  switchToDarkTheme: string;
  switchToLightTheme: string;
}

export const SHARE_MANAGE_COPY: Record<ConversationShareLandingLocale, ShareManageCopy> = {
  "zh-CN": {
    brand: "TCode",
    pageTitle: "我的分享",
    loginTitle: "此浏览器暂无分享管理凭据",
    loginDescription:
      "TCode 不提供网页云账户登录；分享管理绑定发布设备的凭据。请在创建分享的 TCode 桌面客户端「设置 → 数据与统计 → 分享管理」中管理你的分享。",
    emptyTitle: "还没有生效中的分享",
    emptyDescription: "在 TCode 中分享会话后会显示在这里。已过期的分享不会显示。",
    statusActive: "生效中",
    statusRevoked: "已撤销",
    createdAt: "创建于 {time}",
    expiresAt: "到期 {time}",
    visibilityLabel: "可见范围",
    visibilityPrivate: "仅自己",
    visibilityLink: "凭链接查看",
    importLabel: "导入权限",
    importReadonly: "仅查看",
    importImportable: "可导入并继续",
    expiryLabel: "有效期（从现在起）",
    remainingDay: "剩余 1 天",
    remainingDays: "剩余 {count} 天",
    remainingHour: "剩余 1 小时",
    remainingHours: "剩余 {count} 小时",
    remainingLessThanHour: "不足 1 小时",
    more: "更多操作",
    hour: "1 小时",
    hours: "{count} 小时",
    day: "1 天",
    days: "{count} 天",
    copyLink: "复制链接",
    copied: "已复制",
    open: "打开",
    revoke: "撤销",
    restore: "恢复",
    remove: "删除",
    loadMore: "加载更多",
    loadingMore: "正在加载…",
    cancel: "取消",
    makePublicTitle: "改为凭链接可见？",
    makePublicDescription: "拥有链接的任何人都可以查看这个分享，包括未授权访客。",
    makePublicConfirm: "确认公开",
    revokeTitle: "撤销这个分享？",
    revokeDescription:
      "链接会立即失效，之后可以恢复。已打开页面中的下载链接会在短时间内自然失效，已导入的副本不受影响。",
    removeTitle: "删除这个分享？",
    removeDescription: "删除后链接永久失效，分享内容会被清除，无法恢复。",
    rowFailed: "操作失败，请重试。",
    rowRateLimited: "操作过于频繁，请稍后重试。",
    rowRemovedNotice: "有分享已失效，已从列表中移除。",
    loadMoreFailed: "加载失败，请重试。",
    switchToDarkTheme: "切换到深色主题",
    switchToLightTheme: "切换到浅色主题",
  },
  "en-US": {
    brand: "TCode",
    pageTitle: "My shares",
    loginTitle: "No share management credentials in this browser",
    loginDescription:
      "TCode does not use web cloud sign-in; share management is bound to the publishing device. Manage your shares in the TCode desktop app under Settings → Data & Statistics → Share Management.",
    emptyTitle: "No active shares",
    emptyDescription:
      "Conversations you share from TCode appear here. Expired shares are not shown.",
    statusActive: "Active",
    statusRevoked: "Revoked",
    createdAt: "Created {time}",
    expiresAt: "Expires {time}",
    visibilityLabel: "Visibility",
    visibilityPrivate: "Only me",
    visibilityLink: "Anyone with the link",
    importLabel: "Import",
    importReadonly: "View only",
    importImportable: "Import & continue",
    expiryLabel: "Expires after (from now)",
    remainingDay: "1 day left",
    remainingDays: "{count} days left",
    remainingHour: "1 hour left",
    remainingHours: "{count} hours left",
    remainingLessThanHour: "Less than 1 hour left",
    more: "More actions",
    hour: "1 hour",
    hours: "{count} hours",
    day: "1 day",
    days: "{count} days",
    copyLink: "Copy link",
    copied: "Copied",
    open: "Open",
    revoke: "Revoke",
    restore: "Restore",
    remove: "Delete",
    loadMore: "Load more",
    loadingMore: "Loading…",
    cancel: "Cancel",
    makePublicTitle: "Make visible to anyone with the link?",
    makePublicDescription: "Anyone who has the link can view this share.",
    makePublicConfirm: "Make visible",
    revokeTitle: "Revoke this share?",
    revokeDescription:
      "The link stops working now. You can restore it later. Download links in pages that are already open expire shortly; imported copies are not affected.",
    removeTitle: "Delete this share?",
    removeDescription:
      "The link stops working permanently and the shared content is removed. You cannot undo this.",
    rowFailed: "The action failed. Try again.",
    rowRateLimited: "Too many requests. Try again later.",
    rowRemovedNotice: "A share is no longer available and was removed from the list.",
    loadMoreFailed: "Unable to load more. Try again.",
    switchToDarkTheme: "Switch to dark theme",
    switchToLightTheme: "Switch to light theme",
  },
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function formatShareTtl(copy: ShareManageCopy, ttlMs: number): string {
  if (ttlMs % DAY_MS === 0) {
    const count = ttlMs / DAY_MS;
    return (count === 1 ? copy.day : copy.days).replace("{count}", String(count));
  }
  const count = Math.max(1, Math.round(ttlMs / HOUR_MS));
  return (count === 1 ? copy.hour : copy.hours).replace("{count}", String(count));
}

// 只用于展示：过期判定以服务端为准，这里不据此隐藏或改状态。
export function formatShareRemaining(copy: ShareManageCopy, expiresAt: number): string {
  const remainingMs = expiresAt - Date.now();
  if (remainingMs >= DAY_MS) {
    const count = Math.floor(remainingMs / DAY_MS);
    return count === 1 ? copy.remainingDay : copy.remainingDays.replace("{count}", String(count));
  }
  if (remainingMs >= HOUR_MS) {
    const count = Math.floor(remainingMs / HOUR_MS);
    return count === 1 ? copy.remainingHour : copy.remainingHours.replace("{count}", String(count));
  }
  return copy.remainingLessThanHour;
}

export function formatShareTime(timestamp: number, locale: ConversationShareLandingLocale): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(timestamp),
  );
}

export function shareVisibilityOf(mode: ConversationShareAccessMode): ShareVisibility {
  return mode === "private" ? "private" : "link";
}

export function shareImportPermissionOf(mode: ConversationShareAccessMode): ShareImportPermission {
  return mode === "public_importable" ? "importable" : "readonly";
}
