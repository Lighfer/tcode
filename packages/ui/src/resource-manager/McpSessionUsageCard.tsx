import { SESSION_RESIDENT_POLICY } from "@tcode/shared";
import { useTCodeIntl } from "@/i18n/index.js";
import {
  formatBytes,
  type McpSessionUsageRow,
  type McpSessionUsageSummary,
} from "./resourceUsageView.js";

/** 会话标识在界面上只显示前缀；完整标识放在悬停提示里，便于和日志对照。 */
const SESSION_ID_DISPLAY_LENGTH = 8;

const MS_PER_MINUTE = 60_000;

/**
 * 资源管理器「MCP 会话占用」卡片：按持有会话展示 MCP 进程数与内存，并写明会话回收规则。
 * 只做展示；汇总由 `summarizeMcpSessionUsage` 完成，回收参数取自 CLI 常驻池共用的常量。
 */
export function McpSessionUsageCard({ summary }: { summary: McpSessionUsageSummary }) {
  const { intl } = useTCodeIntl();

  return (
    <div
      className="rounded-xl border border-card-border bg-card p-4"
      data-testid="resource-manager-mcp-sessions"
    >
      <div className="text-ui-sm font-medium text-foreground-subtle">
        {intl.formatMessage({ id: "resourceManager.mcpSessions.title" })}
      </div>
      <div className="mt-2 text-ui-sm text-foreground">
        {intl.formatMessage(
          { id: "resourceManager.mcpSessions.summary" },
          {
            sessionCount: String(summary.sessionCount),
            processCount: String(summary.totalProcessCount),
            memory: formatBytes(summary.totalMemoryBytes),
          },
        )}
      </div>
      <ul className="mt-3 flex flex-col gap-1.5">
        {summary.rows.map((row) => (
          <McpSessionUsageItem key={rowKey(row)} row={row} />
        ))}
      </ul>
      <p className="mt-3 text-ui-xs leading-relaxed text-foreground-subtle">
        {intl.formatMessage(
          { id: "resourceManager.mcpSessions.policy" },
          {
            idleMinutes: String(Math.round(SESSION_RESIDENT_POLICY.idleTimeoutMs / MS_PER_MINUTE)),
            highWater: String(SESSION_RESIDENT_POLICY.highWaterCount),
            target: String(SESSION_RESIDENT_POLICY.targetCount),
          },
        )}
      </p>
    </div>
  );
}

function rowKey(row: McpSessionUsageRow): string {
  return row.kind === "session" ? `session:${row.sessionId}` : row.kind;
}

function McpSessionUsageItem({ row }: { row: McpSessionUsageRow }) {
  const { intl } = useTCodeIntl();
  const label =
    row.kind === "session"
      ? intl.formatMessage(
          { id: "resourceManager.mcpSessions.session" },
          { id: row.sessionId.slice(0, SESSION_ID_DISPLAY_LENGTH) },
        )
      : row.kind === "shared"
        ? intl.formatMessage(
            { id: "resourceManager.mcpSessions.shared" },
            { count: String(row.sessionCount) },
          )
        : intl.formatMessage({ id: "resourceManager.mcpSessions.unowned" });

  return (
    <li
      className="flex items-baseline justify-between gap-3 text-ui-xs"
      data-testid="resource-manager-mcp-session-row"
      data-session-kind={row.kind}
    >
      <span
        className="min-w-0 truncate font-mono text-foreground"
        title={row.kind === "session" ? row.sessionId : undefined}
      >
        {label}
      </span>
      <span className="shrink-0 text-foreground-subtle">
        {intl.formatMessage(
          { id: "resourceManager.mcpSessions.rowUsage" },
          { processCount: String(row.processCount), memory: formatBytes(row.memoryBytes) },
        )}
      </span>
    </li>
  );
}
