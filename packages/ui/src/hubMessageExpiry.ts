import type { HubMessageInboxEntry } from "@tcode/shared";

/**
 * Hub 消息的有效期是否已过。
 *
 * Hub 只向终端投递 `expires_at` 晚于当前时刻的消息，所以到期时刻本身即视为已过期；
 * 收件箱保留已经收到的消息，只在列表与正文处标注“已过期”，不删除，也不改变已读状态。
 */
export function isHubMessageExpired(
  entry: Pick<HubMessageInboxEntry, "expiresAt">,
  now: number,
): boolean {
  return entry.expiresAt <= now;
}
