import { DatePicker, Button, Select } from "antd";
import dayjs from "dayjs";
import { useId, useState } from "react";
import { RefreshButton } from "../../components/RefreshButton.js";
import { Toolbar } from "../../components/Toolbar.js";
import { useIpUsers } from "../../hooks/useIpUsers.js";
import { TERMINAL_PLATFORMS } from "../../lib/terminalFilters.js";
import {
  hasUsageFilters,
  presetRange,
  type RangePreset,
  type UsageFilters,
} from "../../lib/usageFilters.js";
import type { UsageData } from "./usageColumns.js";

const DATE_FORMAT = "YYYY-MM-DD";
const PRESET_LABELS: readonly (readonly [RangePreset, string])[] = [
  ["today", "今天"],
  ["last7", "近 7 天"],
  ["last30", "近 30 天"],
];

interface UsageFilterBarProps {
  filters: UsageFilters;
  data: UsageData | undefined;
  loading: boolean;
  onChange: (patch: Partial<UsageFilters>) => void;
  onReset: () => void;
  onRefresh: () => void;
}

function uniqueOptions(values: readonly string[]) {
  return [...new Set(values)].map((value) => ({ value, label: value }));
}

/** 日期范围与终端、模型两个最常用的筛选；供应商、平台、版本折叠在「更多筛选」里。 */
export function UsageFilterBar({
  filters,
  data,
  loading,
  onChange,
  onReset,
  onRefresh,
}: UsageFilterBarProps) {
  const { users } = useIpUsers();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const now = Date.now();
  const moreCount = [filters.providerId, filters.platform, filters.appVersion].filter(
    (value) => value !== undefined,
  ).length;

  const terminalOptions = (data?.terminals ?? []).map((terminal) => {
    const ip = terminal.ipAddress ?? "未知 IP";
    const names = (terminal.ipAddress ? users[terminal.ipAddress] : undefined) ?? [];
    return { value: terminal.id, label: [ip, ...names, terminal.id.slice(0, 8)].join(" · ") };
  });
  const models = data?.models ?? [];
  const presets = PRESET_LABELS.map(([preset, label]) => {
    const range = presetRange(preset, now);
    return { label, value: [dayjs(range.from), dayjs(range.to)] as [dayjs.Dayjs, dayjs.Dayjs] };
  });

  return (
    <div className="filter-bar">
      <Toolbar actions={<RefreshButton loading={loading} onClick={onRefresh} />}>
        <div role="group" aria-label="统计日期范围">
          <DatePicker.RangePicker
            allowClear={false}
            format={DATE_FORMAT}
            presets={presets}
            value={[dayjs(filters.from), dayjs(filters.to)]}
            onChange={(_, [from, to]) => {
              if (from && to) onChange({ from, to });
            }}
          />
        </div>
        <Select
          allowClear
          showSearch={{ optionFilterProp: "label" }}
          aria-label="终端"
          placeholder="全部终端"
          className="toolbar__select"
          value={filters.terminalId}
          options={terminalOptions}
          onChange={(terminalId?: string) => onChange({ terminalId })}
        />
        <Select
          allowClear
          showSearch={{ optionFilterProp: "label" }}
          aria-label="模型"
          placeholder="全部模型"
          className="toolbar__select"
          value={filters.modelId}
          options={uniqueOptions(models.map((model) => model.modelId))}
          onChange={(modelId?: string) => onChange({ modelId })}
        />
        <Button
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setMoreOpen((open) => !open)}
        >
          {moreCount > 0 ? `更多筛选（${moreCount}）` : "更多筛选"}
        </Button>
        <Button disabled={!hasUsageFilters(filters, now)} onClick={onReset}>
          重置
        </Button>
      </Toolbar>
      <div id={moreId} hidden={!moreOpen}>
        <Toolbar>
          <Select
            allowClear
            showSearch={{ optionFilterProp: "label" }}
            aria-label="供应商"
            placeholder="全部供应商"
            className="toolbar__select"
            value={filters.providerId}
            options={uniqueOptions(models.map((model) => model.providerId))}
            onChange={(providerId?: string) => onChange({ providerId })}
          />
          <Select
            allowClear
            aria-label="平台"
            placeholder="全部平台"
            className="toolbar__select"
            value={filters.platform}
            options={Object.entries(TERMINAL_PLATFORMS).map(([value, label]) => ({ value, label }))}
            onChange={(platform?: string) => onChange({ platform })}
          />
          <Select
            allowClear
            aria-label="客户端版本"
            placeholder="全部客户端版本"
            className="toolbar__select"
            value={filters.appVersion}
            options={uniqueOptions(data?.versions ?? [])}
            onChange={(appVersion?: string) => onChange({ appVersion })}
          />
        </Toolbar>
      </div>
    </div>
  );
}
