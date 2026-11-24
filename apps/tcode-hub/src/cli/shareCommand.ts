import { discardShare, purgeExpiredShares } from "../share/shareLifecycle.js";
import { CliUsageError, requireArg, type CliCommand } from "./command.js";

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString("zh-CN", { hour12: false });
}

/** 分享的运维入口：查看有效分享、撤销指定分享、立即清理过期数据。 */
export const shareCommand: CliCommand = {
  name: "share",
  usage: [
    "share list                     列出有效分享（分享码、标题、模式、附件数、过期时间、所有者摘要前缀）",
    "share revoke <分享码>          立即撤销分享并删除其附件",
    "share gc                       立即清理已过期的分享与超时未确认的准备",
  ],
  async run(args, hub) {
    const action = requireArg(args, 0, "list | revoke | gc");
    if (action === "list") {
      const shares = hub.shares.listConfirmed();
      if (shares.length === 0) {
        console.log("当前没有有效分享");
        return;
      }
      for (const share of shares) {
        const revokedTag = share.revokedAt !== null ? "已撤销  " : "";
        console.log(
          `${share.code}  ${share.accessMode}  附件 ${share.uploadedArtifacts}  过期 ${formatTime(share.expiresAt)}  所有者 ${share.ownerId.slice(0, 8)}  ${revokedTag}${share.title}`,
        );
      }
      return;
    }
    if (action === "revoke") {
      const code = requireArg(args, 1, "分享码");
      const share = hub.shares.findByCode(code);
      if (!share) {
        console.log(`分享 ${code} 不存在，无需撤销`);
        return;
      }
      await discardShare(hub.shares, hub.shareFiles, share.id);
      console.log(`已撤销分享 ${code}`);
      return;
    }
    if (action !== "gc") throw new CliUsageError(`未知子命令: ${action}`);
    console.log(`已清理 ${await purgeExpiredShares(hub.shares, hub.shareFiles)} 个过期分享`);
  },
};
