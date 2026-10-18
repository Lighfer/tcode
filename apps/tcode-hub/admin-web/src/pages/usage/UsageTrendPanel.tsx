import { lazy, Suspense, useMemo } from "react";
import { PageLoading } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import { formatNumber } from "../../lib/format.js";
import { fillTrend, type TrendPoint } from "../../lib/usageFilters.js";

// 图表库体积较大，只在有数据需要绘制时才加载。
const UsageTrendChart = lazy(() =>
  import("./UsageTrendChart.js").then((module) => ({ default: module.UsageTrendChart })),
);

function describeTrend(points: readonly TrendPoint[]): string {
  const total = points.reduce((sum, point) => sum + point.requestCount, 0);
  const peak = points.reduce((best, point) =>
    point.requestCount > best.requestCount ? point : best,
  );
  return `共 ${points.length} 天，请求 ${formatNumber(total)} 次，峰值日 ${peak.key}（${formatNumber(peak.requestCount)} 次）`;
}

interface UsageTrendPanelProps {
  trend: readonly TrendPoint[];
  fromMs: number;
  toMs: number;
  title?: string;
}

/** 每日请求次数与 Token 趋势；范围内没有用量的日期按 0 补齐。 */
export function UsageTrendPanel({ trend, fromMs, toMs, title = "每日趋势" }: UsageTrendPanelProps) {
  const points = useMemo(() => fillTrend(trend, fromMs, toMs), [trend, fromMs, toMs]);
  const summary = describeTrend(points);
  return (
    <Panel title={title} extra={<span className="muted">{summary}</span>}>
      <Suspense
        fallback={
          <div className="usage-chart">
            <PageLoading text="图表加载中…" />
          </div>
        }
      >
        <UsageTrendChart trend={points} summary={summary} />
      </Suspense>
    </Panel>
  );
}
