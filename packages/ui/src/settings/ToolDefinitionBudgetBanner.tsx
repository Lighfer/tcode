import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { cn } from "@/components/lib/utils.js";
import { Input } from "@/components/ui/input.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { formatCompactTokenNumber } from "@/lib/tokenNumberFormat.js";
import {
  assessToolDefinitionBudget,
  MAX_TOOL_BUDGET_THRESHOLD_PERCENT,
  MIN_TOOL_BUDGET_THRESHOLD_PERCENT,
  normalizeToolBudgetThresholdPercent,
  readToolBudgetThresholdPercent,
  writeToolBudgetThresholdPercent,
  type ToolDefinitionSummary,
} from "@/settings/toolDefinitionBudget.js";

/**
 * MCP 设置页顶部的工具定义体量汇总条。
 *
 * 只做观测与提示：显示全部已测得服务器的工具定义估算总量；当前激活任务已知模型上下文窗口时附带占比，
 * 占比达到阈值则切换为警示样式。窗口未知时只显示绝对值，不猜测窗口大小，也不显示阈值输入框
 * （阈值此时没有可比较的对象）。阈值只保存在本机，不影响发给模型的请求。
 */
export function ToolDefinitionBudgetBanner({
  summary,
  contextWindow,
}: {
  summary: ToolDefinitionSummary;
  contextWindow: number | null;
}) {
  const { intl, locale } = useTCodeIntl();
  const [thresholdPercent, setThresholdPercent] = useState(() => readToolBudgetThresholdPercent());
  const [thresholdDraft, setThresholdDraft] = useState(() => String(thresholdPercent));
  const assessment = assessToolDefinitionBudget({
    tokens: summary.tokens,
    contextWindow,
    thresholdPercent,
  });
  const exceeds = assessment?.exceeds === true;

  // 提交时统一收敛到允许范围：输入框允许中途输入任意文本，只有失焦或回车才落盘。
  const commitThreshold = () => {
    const next = normalizeToolBudgetThresholdPercent(thresholdDraft);
    setThresholdPercent(next);
    setThresholdDraft(String(next));
    writeToolBudgetThresholdPercent(next);
  };

  return (
    <div
      role="note"
      data-testid="mcp-tool-budget-banner"
      data-exceeds={exceeds ? "true" : "false"}
      data-tool-definition-tokens={summary.tokens}
      // 窗口最窄 480px：说明区保持可读宽度，阈值输入放不下时换到说明下方，而不是挤窄文字。
      className={cn(
        "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-ui-base",
        exceeds
          ? "border-warning/30 bg-warning/10 text-foreground"
          : "border-border bg-card text-foreground-subtle",
      )}
    >
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        {exceeds ? (
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        ) : null}
        <div className="min-w-0 flex-1 space-y-1">
          <p className={exceeds ? "font-medium text-foreground" : "text-foreground"}>
            {intl.formatMessage(
              { id: "settings.mcp.toolBudget.summary" },
              {
                tokens: formatCompactTokenNumber(locale, summary.tokens),
                toolCount: String(summary.toolCount),
                serverCount: String(summary.measuredServerCount),
              },
            )}
          </p>
          {assessment && contextWindow ? (
            <p className="text-ui-sm" data-testid="mcp-tool-budget-ratio">
              {intl.formatMessage(
                { id: "settings.mcp.toolBudget.ratio" },
                {
                  percent: String(assessment.percent),
                  window: formatCompactTokenNumber(locale, contextWindow),
                },
              )}
            </p>
          ) : null}
          {summary.unmeasuredServerCount > 0 ? (
            <p className="text-ui-sm text-foreground-subtle">
              {intl.formatMessage(
                { id: "settings.mcp.toolBudget.unmeasured" },
                { count: String(summary.unmeasuredServerCount) },
              )}
            </p>
          ) : null}
          {exceeds ? (
            <p className="text-ui-sm text-foreground-subtle" data-testid="mcp-tool-budget-warning">
              {intl.formatMessage({ id: "settings.mcp.toolBudget.warning" })}
            </p>
          ) : null}
        </div>
      </div>
      {assessment ? (
        <label className="flex shrink-0 items-center gap-2 text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "settings.mcp.toolBudget.threshold" })}
          <Input
            type="number"
            inputMode="numeric"
            size="sm"
            className="w-16"
            min={MIN_TOOL_BUDGET_THRESHOLD_PERCENT}
            max={MAX_TOOL_BUDGET_THRESHOLD_PERCENT}
            step={1}
            value={thresholdDraft}
            aria-label={intl.formatMessage({ id: "settings.mcp.toolBudget.thresholdAria" })}
            data-testid="mcp-tool-budget-threshold"
            onChange={(event) => setThresholdDraft(event.target.value)}
            onBlur={commitThreshold}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              }
            }}
          />
          <span aria-hidden="true">%</span>
        </label>
      ) : null}
    </div>
  );
}
