// 只注册趋势图用到的图表与组件，避免把整个 ECharts 打进页面分块。
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import {
  init,
  // 避开 oxlint react/rules-of-hooks 把顶层 ECharts 注册函数 use 误判为 React 19 use() Hook。
  use as registerECharts,
  type EChartsCoreOption,
  type EChartsType,
} from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";

registerECharts([
  BarChart,
  LineChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

export { init };
export type { EChartsCoreOption, EChartsType };
