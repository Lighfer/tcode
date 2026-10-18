import { EmptyState } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import type { UsageView } from "../../hooks/useOverviewData.js";
import { UsageTrendPanel } from "../usage/UsageTrendPanel.js";
import { BlockState } from "./BlockState.js";

const TITLE = "近 7 天用量";

/** 近 7 天的请求与 Token 趋势；还没有任何用量时只给一句空状态，不画全 0 的图。 */
export function TrendBlock({ state }: { state: AsyncState<UsageView> }) {
  const view = state.data;
  if (view?.trend.some((row) => row.requestCount > 0)) {
    return <UsageTrendPanel title={TITLE} trend={view.trend} fromMs={view.from} toMs={view.to} />;
  }
  return (
    <Panel title={TITLE}>
      <BlockState state={state}>{() => <EmptyState title="近 7 天暂无用量上报" />}</BlockState>
    </Panel>
  );
}
