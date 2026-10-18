import type { api } from "../../api/endpoints.js";
import { EmptyState } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import { formatPercent } from "../../lib/format.js";
import { versionDistribution, type VersionShare } from "../../lib/overviewModel.js";
import { BlockState } from "./BlockState.js";

type TerminalsState = AsyncState<Awaited<ReturnType<typeof api.terminals>>>;

const colorClass = (share: VersionShare, index: number) =>
  `version-color-${share.other ? "other" : index}`;

const shareLabel = (share: VersionShare) =>
  `${share.version} · ${share.count} 台（${formatPercent(share.ratio)}）`;

/** 终端版本分布：一条分段条给出整体比例，下方图例逐项写明版本、台数与占比。 */
export function VersionPanel({ state }: { state: TerminalsState }) {
  return (
    <Panel
      title="终端版本分布"
      extra={
        state.data && state.data.terminals.length > 0 ? (
          <span className="muted">共 {state.data.terminals.length} 台</span>
        ) : null
      }
    >
      <BlockState state={state}>
        {({ terminals }) => {
          const shares = versionDistribution(terminals);
          if (shares.length === 0) return <EmptyState title="还没有登记终端" />;
          return (
            <div className="version-panel">
              <div className="version-bar" aria-hidden>
                {shares.map((share, index) => (
                  <span
                    key={share.version}
                    className={`version-bar__segment ${colorClass(share, index)}`}
                    style={{ flexGrow: share.count }}
                    title={shareLabel(share)}
                  />
                ))}
              </div>
              <ul className="version-legend">
                {shares.map((share, index) => (
                  <li key={share.version} className="version-legend__item">
                    <span className={`version-legend__swatch ${colorClass(share, index)}`} />
                    <span className="version-legend__name mono">{share.version}</span>
                    <span className="version-legend__count numeric">{share.count} 台</span>
                    <span className="version-legend__ratio numeric muted">
                      {formatPercent(share.ratio)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        }}
      </BlockState>
    </Panel>
  );
}
