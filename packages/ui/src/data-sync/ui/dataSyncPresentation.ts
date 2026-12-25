import type { DataSyncBlockedReason, DataSyncModelOverrideSummary } from "@tcode/shared";

import { useTCodeIntl } from "@/i18n/IntlProvider.js";

import type { DataSyncCategoryId } from "@/data-sync/contract.js";
import { DATA_SYNC_STOPPED_ERROR } from "@/data-sync/app/marketplacePluginSync.js";
import {
  type DataSyncDependencyKeys,
  type DataSyncMissingDependencies,
  type DataSyncRowStatus,
} from "@/data-sync/domain/compare.js";

import {
  DATA_SYNC_OFFLINE_ERROR,
  DATA_SYNC_PREFLIGHT_TIMEOUT_ERROR,
  type DataSyncCategoryView,
  type DataSyncItemError,
} from "@/data-sync/app/useDataSyncDialog.js";

// 模型提供商是只读分类，不是 IDataSyncCategoryService：不参与勾选与「推送全部」，单独渲染。
export type ActiveTab = "overview" | "providers" | DataSyncCategoryId;
export type FormatMessage = ReturnType<typeof useTCodeIntl>["intl"]["formatMessage"];

export const BLOCKED_REASON_MESSAGE_ID: Record<DataSyncBlockedReason, string> = {
  "size-limit": "remoteSync.blocked.sizeLimit",
  "contains-symlink": "remoteSync.blocked.containsSymlink",
  "target-symlink": "remoteSync.blocked.targetSymlink",
  "compat-directory": "remoteSync.blocked.compatDirectory",
  "external-directory": "remoteSync.blocked.externalDirectory",
  "target-compat-config": "remoteSync.blocked.targetCompatConfig",
  "source-removed": "remoteSync.blocked.sourceRemoved",
  "remote-latest-mismatch": "remoteSync.blocked.remoteLatestMismatch",
  "cross-marketplace-dependency": "remoteSync.blocked.crossMarketplaceDependency",
  "unsupported-source": "remoteSync.blocked.unsupportedSource",
};

// 标签颜色遵循 DESIGN.md 的 *-surface 语义对；「更新」用蓝色的 progress surface，
// 颜色随宿主既有语义token变化，不以系统媒体查询替代宿主选择。
export const BADGE_CLASS: Record<Exclude<DataSyncRowStatus, "blocked">, string> = {
  push: "bg-success-surface text-success-surface-foreground",
  update: "bg-progress-surface text-progress-surface-foreground",
  difference: "bg-warning-surface text-warning-surface-foreground",
  synced: "bg-surface text-foreground-subtle",
};

export function formatPushError(formatMessage: FormatMessage, error: string): string {
  if (error === DATA_SYNC_OFFLINE_ERROR) {
    return formatMessage({ id: "remoteSync.error.offline" });
  }
  if (error === DATA_SYNC_PREFLIGHT_TIMEOUT_ERROR) {
    return formatMessage({ id: "remoteSync.error.preflightTimeout" });
  }
  return formatMessage({ id: "remoteSync.error.pushFailed" }, { error });
}

export function formatItemError(formatMessage: FormatMessage, error: DataSyncItemError): string {
  if (error.message === DATA_SYNC_STOPPED_ERROR) {
    return formatMessage({ id: "remoteSync.item.stopped" });
  }
  return error.status === "conflict"
    ? formatMessage({ id: "remoteSync.item.conflict" })
    : formatMessage(
        { id: "remoteSync.item.failed" },
        { error: error.message ?? formatMessage({ id: "remoteSync.item.unknownError" }) },
      );
}

/** 按来源或目标展示具体模型与可选档位。跟随主模型的条目没有独立模型名。 */
export function formatModelOverride(
  formatMessage: FormatMessage,
  id: "remoteSync.subagents.builtInModel" | "remoteSync.subagents.targetModel",
  summary: DataSyncModelOverrideSummary,
): string {
  if (summary.inheritParentModel) return formatMessage({ id: `${id}FollowMain` });
  return summary.reasoningLevel
    ? formatMessage(
        { id: `${id}WithReasoning` },
        { model: summary.modelId, level: summary.reasoningLevel },
      )
    : formatMessage({ id }, { model: summary.modelId });
}

/** 多个缺失项合并为一行：同类名称之间、MCP 与技能两组之间各用本地化分隔符。 */
export function formatMissingDependencies(
  formatMessage: FormatMessage,
  missing: DataSyncMissingDependencies,
): string {
  const nameSeparator = formatMessage({ id: "remoteSync.dependency.nameSeparator" });
  const groups: string[] = [];
  if (missing.mcpServers.length > 0) {
    groups.push(
      formatMessage(
        { id: "remoteSync.dependency.missingMcp" },
        { names: missing.mcpServers.join(nameSeparator) },
      ),
    );
  }
  if (missing.skills.length > 0) {
    groups.push(
      formatMessage(
        { id: "remoteSync.dependency.missingSkills" },
        { names: missing.skills.join(nameSeparator) },
      ),
    );
  }
  return groups.join(formatMessage({ id: "remoteSync.dependency.groupSeparator" }));
}

/** 依赖提示的两端列表：只用已就绪分类的最近一次加载结果，推送后刷新完成即随之更新。 */
export function readyDependencyKeys(
  view: DataSyncCategoryView | undefined,
): DataSyncDependencyKeys | undefined {
  return view?.phase === "ready" ? { source: view.sourceKeys, target: view.targetKeys } : undefined;
}
