import { cn } from "@/components/lib/utils.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { formatCompactTokenNumber } from "@/lib/tokenNumberFormat.js";

/**
 * 一行“N 个工具 · 约 X tokens”，用于 MCP 服务器行、插件分组标题和插件详情。
 *
 * `tokens` 缺省表示尚未测得（旧版 CLI、工具表还没取回、服务器未连接），此时不渲染，
 * 避免把“未测得”显示成 0。
 */
export function ToolDefinitionStat({
  toolCount,
  tokens,
  className,
}: {
  toolCount?: number;
  tokens?: number;
  className?: string;
}) {
  const { intl, locale } = useTCodeIntl();

  if (typeof tokens !== "number") {
    return null;
  }

  return (
    <span
      className={cn("shrink-0 text-ui-sm font-normal text-foreground-subtle", className)}
      data-testid="mcp-tool-definition-stat"
      data-tool-definition-tokens={tokens}
    >
      {intl.formatMessage(
        { id: "settings.mcp.toolDefinition.stat" },
        { toolCount: String(toolCount ?? 0), tokens: formatCompactTokenNumber(locale, tokens) },
      )}
    </span>
  );
}
