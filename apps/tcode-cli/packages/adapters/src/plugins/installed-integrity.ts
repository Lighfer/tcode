import type { PluginDiagnostic } from "@tcode/contracts";
import type { RejectedRecord } from "@tcode/shared/node";

/**
 * 被排除记录对应的插件发现诊断：写明插件、原因和修复方式，不静默丢弃。
 * 封印算法与读取规则的所有者是 `@tcode/shared/node` 的 installedPluginIntegrity，本文件只负责适配层的诊断投影。
 */
export function toUntrustedRecordDiagnostic(
  rejected: RejectedRecord<{ id: string; installPath: string }>,
): PluginDiagnostic {
  return {
    code: "plugin_installed_record_untrusted",
    message: `插件 ${rejected.record.id} 的安装记录没有通过完整性校验（${rejected.reason}），未作为已安装插件加载；请在插件市场重新安装。`,
    path: rejected.record.installPath,
    pluginId: rejected.record.id,
    severity: "warning",
  };
}
