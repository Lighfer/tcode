import { useEffect, useRef } from "react";
import type { TrendPoint } from "../../lib/usageFilters.js";
import { init, type EChartsType } from "./echarts.js";
import { buildTrendOption } from "./trendOption.js";

/** 每日趋势图；画布对读屏不可见，由 `summary` 给出等价的文字摘要。 */
export function UsageTrendChart({
  trend,
  summary,
}: {
  trend: readonly TrendPoint[];
  summary: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType>(undefined);

  useEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    const instance = init(element);
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = undefined;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(buildTrendOption(trend), true);
  }, [trend]);

  return <div ref={container} className="usage-chart" role="img" aria-label={summary} />;
}
