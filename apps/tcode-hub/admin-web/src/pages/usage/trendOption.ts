import { formatCompactNumber, formatNumber } from "../../lib/format.js";
import type { TrendPoint } from "../../lib/usageFilters.js";
import type { EChartsCoreOption } from "./echarts.js";

const AXIS_TEXT = { color: "#63636b", fontSize: 11 } as const;
const GRID_LINE = { lineStyle: { color: "#efeff1" } } as const;

/** 日期标签：同一年内省略年份，跨年时保留完整日期。 */
function dateLabels(trend: readonly TrendPoint[]): string[] {
  const firstYear = trend[0]?.key.slice(0, 4);
  const sameYear = trend.every((point) => point.key.startsWith(firstYear ?? ""));
  return trend.map((point) => (sameYear ? point.key.slice(5) : point.key));
}

/** 每日请求次数（柱，左轴）与总 Token（折线，右轴）。 */
export function buildTrendOption(trend: readonly TrendPoint[]): EChartsCoreOption {
  return {
    animationDuration: 300,
    color: ["#c7d2fe", "#4f46e5"],
    grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: "#52525b", fontSize: 12 },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      valueFormatter: (value: number | string) => formatNumber(Number(value)),
    },
    xAxis: {
      type: "category",
      data: dateLabels(trend),
      axisTick: { alignWithLabel: true },
      axisLabel: AXIS_TEXT,
    },
    yAxis: [
      {
        type: "value",
        minInterval: 1,
        axisLabel: { ...AXIS_TEXT, formatter: formatCompactNumber },
        splitLine: GRID_LINE,
      },
      {
        type: "value",
        axisLabel: { ...AXIS_TEXT, formatter: formatCompactNumber },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: "请求次数",
        type: "bar",
        barMaxWidth: 28,
        itemStyle: { borderRadius: [3, 3, 0, 0] },
        data: trend.map((point) => point.requestCount),
      },
      {
        name: "总 Token",
        type: "line",
        yAxisIndex: 1,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2 },
        data: trend.map((point) => point.totalTokens),
      },
    ],
  };
}
