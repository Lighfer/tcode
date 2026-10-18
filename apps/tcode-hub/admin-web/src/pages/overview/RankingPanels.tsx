import { Button } from "antd";
import type { ReactNode } from "react";
import type { TerminalEntry } from "../../api/types.js";
import { EmptyState } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import { TerminalIp } from "../../components/TerminalIp.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import { RANKING_SIZE, type UsageView } from "../../hooks/useOverviewData.js";
import { formatCompactNumber, formatNumber, shortHash } from "../../lib/format.js";
import { barRatios, splitModelKey } from "../../lib/overviewModel.js";
import type { RouteId } from "../../routes.js";
import { BlockState } from "./BlockState.js";

interface RankingRow {
  readonly key: string;
  readonly name: ReactNode;
  readonly detail: string;
  readonly requestCount: number;
}

/** 排行列表：序号、名称与说明、相对请求数的横条，右侧是请求次数。 */
function RankingList({ rows }: { rows: readonly RankingRow[] }) {
  const ratios = barRatios(rows.map((row) => row.requestCount));
  return (
    <ol className="ranking-list">
      {rows.map((row, index) => (
        <li key={row.key} className="ranking-item">
          <span className="ranking-item__rank numeric">{index + 1}</span>
          <span className="ranking-item__main">
            <span className="ranking-item__name">{row.name}</span>
            <span className="ranking-item__detail muted">{row.detail}</span>
            <span className="ranking-item__bar" aria-hidden>
              <span style={{ width: `${Math.max(2, (ratios[index] ?? 0) * 100)}%` }} />
            </span>
          </span>
          <span className="ranking-item__value numeric">
            {formatNumber(row.requestCount)}
            <span className="muted"> 次</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

interface RankingPanelProps {
  title: string;
  empty: string;
  state: AsyncState<UsageView>;
  toRows: (view: UsageView) => RankingRow[];
  onNavigate: (route: RouteId) => void;
}

function RankingPanel({ title, empty, state, toRows, onNavigate }: RankingPanelProps) {
  return (
    <Panel
      title={title}
      extra={
        <Button type="link" size="small" onClick={() => onNavigate("usage")}>
          查看全部
        </Button>
      }
    >
      <BlockState state={state}>
        {(view) => {
          const rows = toRows(view);
          return rows.length > 0 ? <RankingList rows={rows} /> : <EmptyState title={empty} />;
        }}
      </BlockState>
    </Panel>
  );
}

const tokenText = (tokens: number) => `${formatCompactNumber(tokens)} Token`;

function modelRows(view: UsageView): RankingRow[] {
  return view.rows.slice(0, RANKING_SIZE).map((row) => {
    const { providerId, modelId } = splitModelKey(row.key);
    return {
      key: row.key,
      name: <span title={modelId}>{modelId}</span>,
      detail: `${providerId || "未知供应商"} · ${tokenText(row.totalTokens)}`,
      requestCount: row.requestCount,
    };
  });
}

function terminalRows(view: UsageView, terminals: readonly TerminalEntry[]): RankingRow[] {
  const byId = new Map(terminals.map((terminal) => [terminal.id, terminal]));
  return view.rows.slice(0, RANKING_SIZE).map((row) => {
    const terminal = byId.get(row.key);
    return {
      key: row.key,
      name: terminal ? (
        <TerminalIp ip={terminal.ipAddress} />
      ) : (
        <span className="mono" title={row.key}>
          {shortHash(row.key)}
        </span>
      ),
      detail: `${terminal ? `v${terminal.appVersion}` : "终端记录已删除"} · ${tokenText(row.totalTokens)}`,
      requestCount: row.requestCount,
    };
  });
}

/** 模型使用 Top 5：近 7 天按请求数。 */
export function ModelRankingPanel(props: Pick<RankingPanelProps, "state" | "onNavigate">) {
  return (
    <RankingPanel
      title="模型使用 Top 5"
      empty="近 7 天暂无模型用量"
      toRows={modelRows}
      {...props}
    />
  );
}

/** 终端使用 Top 5：近 7 天按请求数，终端信息取自同一响应附带的终端列表。 */
export function TerminalRankingPanel(props: Pick<RankingPanelProps, "state" | "onNavigate">) {
  return (
    <RankingPanel
      title="终端使用 Top 5"
      empty="近 7 天暂无终端用量"
      toRows={(view) => terminalRows(view, view.terminals)}
      {...props}
    />
  );
}
