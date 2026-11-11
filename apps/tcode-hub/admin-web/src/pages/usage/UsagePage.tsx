import { Button, Segmented, Table } from "antd";
import { useCallback, useEffect, useId, useState } from "react";
import { api } from "../../api/endpoints.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { SettingOutlined } from "../../components/icons.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { StatStrip } from "../../components/StatStrip.js";
import { useAsync } from "../../hooks/useAsync.js";
import { refreshIpUsers } from "../../hooks/useIpUsers.js";
import { useAutoRefresh } from "../../hooks/useAutoRefresh.js";
import { usePersistedList } from "../../hooks/usePersistedList.js";
import { formatNumber, formatPercent, formatSeconds } from "../../lib/format.js";
import {
  DEFAULT_USAGE_OPTIONAL_COLUMNS,
  sanitizeUsageColumns,
  USAGE_COLUMNS_STORAGE_KEY,
} from "../../lib/usageColumnChoices.js";
import {
  defaultUsageFilters,
  hasUsageFilters,
  resetSort,
  resetUsageFilters,
  toUsageParams,
  USAGE_GROUP_LABELS,
  USAGE_PAGE_SIZES,
  withSort,
  type UsageFilters,
  type UsageGroup,
  type UsageSort,
} from "../../lib/usageFilters.js";
import { UsageColumnChooser } from "./UsageColumnChooser.js";
import { UsageFilterBar } from "./UsageFilterBar.js";
import { usageColumns, type UsageData, type UsageRow } from "./usageColumns.js";
import { UsageTrendPanel } from "./UsageTrendPanel.js";

const REFRESH_INTERVAL_MS = 30_000;
const USAGE_SCOPE =
  "客户端自动上报模型用量，页面每 30 秒刷新，统计日期按北京时间计算。仅统计模型、次数、Token、耗时和结果，不收集对话、文件路径或密钥。人名标签来自当前 IP 对照，不代表历史使用人。旧客户端升级后才会自动上报，本地仍保留的用量会补传。";
const GROUP_OPTIONS = (Object.keys(USAGE_GROUP_LABELS) as UsageGroup[]).map((value) => ({
  value,
  label: USAGE_GROUP_LABELS[value],
}));

function UsageSummary({ summary }: { summary: UsageData["summary"] }) {
  return (
    <StatStrip
      label="用量汇总"
      items={[
        { key: "requests", label: "请求次数", value: formatNumber(summary.requestCount) },
        {
          key: "tokens",
          label: "总 Token",
          value: formatNumber(summary.totalTokens),
          hint: `输入 ${formatNumber(summary.inputTokens)} · 输出 ${formatNumber(summary.outputTokens)}`,
        },
        { key: "errorRate", label: "失败率", value: formatPercent(summary.errorRate) },
        { key: "duration", label: "平均耗时", value: formatSeconds(summary.averageDurationMs) },
        {
          key: "ttft",
          label: "平均首 Token",
          value: summary.averageTtftMs === null ? "暂无数据" : formatSeconds(summary.averageTtftMs),
        },
      ]}
    />
  );
}

export function UsagePage() {
  const [filters, setFilters] = useState<UsageFilters>(() => defaultUsageFilters(Date.now()));
  const load = useCallback(() => api.usage(toUsageParams(filters)), [filters]);
  const state = useAsync(load);
  const { data } = state;
  useAutoRefresh(state.reload, REFRESH_INTERVAL_MS, state.loading);
  const [optionalColumns, setOptionalColumns] = usePersistedList(
    USAGE_COLUMNS_STORAGE_KEY,
    sanitizeUsageColumns,
    DEFAULT_USAGE_OPTIONAL_COLUMNS,
  );
  const [columnsOpen, setColumnsOpen] = useState(false);
  const columnsId = useId();

  // 数据减少后当前页可能已不存在，回到第一页。
  useEffect(() => {
    if (data && data.rows.length === 0 && data.total > 0) {
      setFilters((current) => (current.page === 1 ? current : { ...current, page: 1 }));
    }
  }, [data]);

  const update = (patch: Partial<UsageFilters>) =>
    setFilters((current) => ({ ...current, ...patch, page: 1 }));
  const reset = () => setFilters((current) => resetUsageFilters(current, Date.now()));
  const refresh = () => {
    state.reload();
    void refreshIpUsers();
  };

  return (
    <>
      <PageHeader title="使用统计" hint={USAGE_SCOPE} />
      <UsageFilterBar
        filters={filters}
        data={data}
        loading={state.loading}
        onChange={update}
        onReset={reset}
        onRefresh={refresh}
      />
      <DataState state={state}>
        {(view) =>
          view.summary.requestCount === 0 ? (
            <Panel>
              <EmptyState
                title="当前筛选范围内还没有客户端用量。升级客户端并使用模型后会自动上报，也可以调整日期或筛选条件。"
                action={
                  hasUsageFilters(filters, Date.now()) ? (
                    <Button onClick={reset}>重置筛选</Button>
                  ) : undefined
                }
              />
            </Panel>
          ) : (
            <>
              <UsageSummary summary={view.summary} />
              <UsageTrendPanel trend={view.trend} fromMs={view.from} toMs={view.to} />
              <Panel
                flush
                title={`按${USAGE_GROUP_LABELS[view.groupBy]}汇总 · 共 ${formatNumber(view.total)} 组`}
                extra={
                  <>
                    <Segmented<UsageGroup>
                      aria-label="汇总维度"
                      options={GROUP_OPTIONS}
                      value={filters.groupBy}
                      onChange={(groupBy) => update({ groupBy })}
                    />
                    <Button
                      icon={<SettingOutlined />}
                      aria-expanded={columnsOpen}
                      aria-controls={columnsId}
                      onClick={() => setColumnsOpen((open) => !open)}
                    >
                      列设置
                    </Button>
                  </>
                }
              >
                <UsageColumnChooser
                  id={columnsId}
                  open={columnsOpen}
                  value={optionalColumns}
                  onChange={setOptionalColumns}
                />
                <Table<UsageRow>
                  rowKey="key"
                  size="small"
                  columns={usageColumns(view, filters, optionalColumns)}
                  dataSource={view.rows}
                  scroll={{ x: "max-content" }}
                  pagination={{
                    current: view.page,
                    pageSize: view.pageSize,
                    total: view.total,
                    pageSizeOptions: [...USAGE_PAGE_SIZES],
                    showSizeChanger: true,
                    hideOnSinglePage: view.total <= USAGE_PAGE_SIZES[0],
                  }}
                  onChange={(pagination, _filters, sorter, extra) => {
                    if (extra.action === "paginate") {
                      setFilters((current) => ({
                        ...current,
                        page: pagination.current ?? 1,
                        pageSize: pagination.pageSize ?? current.pageSize,
                      }));
                    } else if (extra.action === "sort") {
                      const active = Array.isArray(sorter) ? sorter[0] : sorter;
                      setFilters((current) =>
                        active?.order && active.columnKey
                          ? withSort(
                              current,
                              active.columnKey as UsageSort,
                              active.order === "ascend" ? "asc" : "desc",
                            )
                          : resetSort(current),
                      );
                    }
                  }}
                />
              </Panel>
            </>
          )
        }
      </DataState>
    </>
  );
}
