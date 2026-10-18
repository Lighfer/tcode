import { useMemo } from "react";
import { PageHeader } from "../../components/PageHeader.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { useOverviewData } from "../../hooks/useOverviewData.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import { buildAttentionItems, buildDailySeries } from "../../lib/overviewModel.js";
import type { RouteId } from "../../routes.js";
import { AttentionPanel } from "./AttentionPanel.js";
import { EntryCards } from "./EntryCards.js";
import { KpiCards } from "./KpiCards.js";
import { ModelRankingPanel, TerminalRankingPanel } from "./RankingPanels.js";
import { SystemInfoPanel } from "./SystemInfoPanel.js";
import { TrendBlock } from "./TrendBlock.js";
import { VersionPanel } from "./VersionPanel.js";

const SCOPE_HINT =
  "用量为最近 7 天，按北京时间计日，来自终端自动上报；在线指 45 秒内有心跳；页面每 30 秒自动刷新。";

/** 已读到数据，或已确认失败；用于判断「没有待处理事项」是否有依据。 */
const settled = (state: AsyncState<unknown>) =>
  state.data !== undefined || state.error !== undefined;

/** 运营看板：核心指标、近 7 天趋势与待处理事项、排行与分布、内容入口，系统信息默认折叠。 */
export function OverviewPage({ onNavigate }: { onNavigate: (route: RouteId) => void }) {
  const data = useOverviewData();
  const { overview, terminals, modelUsage, terminalUsage, skills, failedBlocks, now } = data;
  const usage = modelUsage.data;
  const series = useMemo(
    () => (usage ? buildDailySeries(usage.trend, usage.to - 1) : undefined),
    [usage],
  );
  const attention = buildAttentionItems({
    overview: overview.data,
    terminals: terminals.data?.terminals,
    today: series?.at(-1),
    failedBlocks,
    now,
  });

  return (
    <div className="overview">
      <PageHeader title="概览" hint={SCOPE_HINT}>
        <RefreshButton loading={data.loading} onClick={data.reload} />
      </PageHeader>
      <KpiCards
        terminals={terminals}
        terminalUsage={terminalUsage}
        series={series}
        usageFailed={modelUsage.error !== undefined}
        onNavigate={onNavigate}
      />
      <div className="overview-row overview-row--trend">
        <TrendBlock state={modelUsage} />
        <div className="overview-side">
          <AttentionPanel
            items={attention}
            ready={settled(overview) && settled(terminals) && settled(modelUsage)}
            onNavigate={onNavigate}
            onRetry={data.reloadBlock}
          />
          <VersionPanel state={terminals} />
        </div>
      </div>
      <div className="overview-row overview-row--ranking">
        <ModelRankingPanel state={modelUsage} onNavigate={onNavigate} />
        <TerminalRankingPanel state={terminalUsage} onNavigate={onNavigate} />
      </div>
      <EntryCards overview={overview} skills={skills} onNavigate={onNavigate} />
      <SystemInfoPanel state={overview} />
    </div>
  );
}
