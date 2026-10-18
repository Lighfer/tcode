import type { TableColumnsType } from "antd";
import type { api } from "../../api/endpoints.js";
import { IdText } from "../../components/IdText.js";
import { TerminalIp } from "../../components/TerminalIp.js";
import { formatNumber, formatPercent, formatSeconds } from "../../lib/format.js";
import {
  terminalOsLabel,
  terminalPlatformLabel,
  TERMINAL_PLATFORMS,
} from "../../lib/terminalFilters.js";
import type { UsageOptionalColumn } from "../../lib/usageColumnChoices.js";
import { USAGE_GROUP_LABELS, type UsageFilters, type UsageSort } from "../../lib/usageFilters.js";

export type UsageData = Awaited<ReturnType<typeof api.usage>>;
export type UsageRow = UsageData["rows"][number];

type NumericKey = {
  [K in keyof UsageRow]-?: UsageRow[K] extends number ? K : never;
}[keyof UsageRow];

function GroupCell({ data, row }: { data: UsageData; row: UsageRow }) {
  if (data.groupBy === "terminal") {
    const terminal = data.terminals.find((item) => item.id === row.key);
    if (terminal) {
      return (
        <div className="usage-group-cell">
          <TerminalIp ip={terminal.ipAddress} />
          <span className="muted wrap-anywhere">
            {terminalOsLabel(terminal.platform, terminal.osVersion)} · {terminal.appVersion}
          </span>
          <IdText value={terminal.id} label="安装标识" maxLength={13} />
        </div>
      );
    }
  }
  if (data.groupBy === "platform") {
    return <>{terminalPlatformLabel(row.key as keyof typeof TERMINAL_PLATFORMS)}</>;
  }
  return <span className="wrap-anywhere">{row.key}</span>;
}

/**
 * 明细表列：表头点击排序（服务端排序），顺序为先从高到低、再从低到高，第三次点击回到默认排序。
 * 输入 / 输出、成功 / 失败 / 取消拆为独立列，每个服务端排序指标都有对应的可排序列且始终显示；
 * 不参与排序的诊断类列只在 `optionalColumns` 选中时显示。
 */
export function usageColumns(
  data: UsageData,
  filters: UsageFilters,
  optionalColumns: readonly UsageOptionalColumn[],
): TableColumnsType<UsageRow> {
  const shown = new Set(optionalColumns);
  const optional = (key: UsageOptionalColumn, column: TableColumnsType<UsageRow>[number]) =>
    shown.has(key) ? [column] : [];
  const sortOrder = (key: UsageSort) =>
    filters.sort === key
      ? filters.order === "desc"
        ? ("descend" as const)
        : ("ascend" as const)
      : null;

  const metric = (
    key: NumericKey,
    title: string,
    width: number,
    format: (value: number) => string = formatNumber,
    sortKey?: UsageSort,
  ): TableColumnsType<UsageRow>[number] => ({
    title,
    key,
    width,
    align: "right",
    ...(sortKey
      ? {
          sorter: true,
          sortOrder: sortOrder(sortKey),
          sortDirections: ["descend", "ascend"] as const,
        }
      : {}),
    render: (_, row) => <span className="numeric">{format(row[key])}</span>,
  });

  return [
    {
      title: USAGE_GROUP_LABELS[data.groupBy],
      key: "group",
      width: 260,
      fixed: "left",
      render: (_, row) => <GroupCell data={data} row={row} />,
    },
    metric("requestCount", "请求", 84, formatNumber, "requestCount"),
    ...optional("successCount", metric("successCount", "成功", 76)),
    metric("errorCount", "失败", 84, formatNumber, "errorCount"),
    ...optional("cancelledCount", metric("cancelledCount", "取消", 76)),
    metric("totalTokens", "总 Token", 104, formatNumber, "totalTokens"),
    metric("inputTokens", "输入 Token", 112, formatNumber, "inputTokens"),
    metric("outputTokens", "输出 Token", 112, formatNumber, "outputTokens"),
    ...optional("cache", {
      title: "缓存读 / 写",
      key: "cache",
      width: 184,
      align: "right",
      render: (_, row) => (
        <span className="numeric">
          {formatNumber(row.cacheReadTokens)} / {formatNumber(row.cacheWriteTokens)}
        </span>
      ),
    }),
    ...optional("reasoningTokens", metric("reasoningTokens", "推理 Token", 108)),
    ...optional("retryCount", metric("retryCount", "重试", 72)),
    metric("durationMs", "总耗时", 100, formatSeconds, "durationMs"),
    metric("averageDurationMs", "平均耗时", 108, formatSeconds, "averageDurationMs"),
    metric("errorRate", "失败率", 92, formatPercent, "errorRate"),
  ];
}
