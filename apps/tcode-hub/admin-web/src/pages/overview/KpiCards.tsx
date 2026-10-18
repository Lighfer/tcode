import type { ReactNode } from "react";
import type { api } from "../../api/endpoints.js";
import {
  BarChartOutlined,
  DashboardOutlined,
  DesktopOutlined,
  SendOutlined,
  ThunderboltOutlined,
} from "../../components/icons.js";
import { Sparkline } from "../../components/Sparkline.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import type { UsageView } from "../../hooks/useOverviewData.js";
import { formatCompactNumber, formatNumber, formatPercent } from "../../lib/format.js";
import {
  errorRateOf,
  isErrorRateElevated,
  requestDelta,
  type DailyPoint,
  type RequestDelta,
} from "../../lib/overviewModel.js";
import type { RouteId } from "../../routes.js";

type TerminalsState = AsyncState<Awaited<ReturnType<typeof api.terminals>>>;
type KpiKey = "online" | "active" | "requests" | "tokens" | "errors";

interface KpiCardModel {
  readonly key: KpiKey;
  readonly value: string;
  /** 数值后的弱化补充，如「/ 48」。 */
  readonly unit?: string;
  readonly hint?: string;
  readonly warn?: boolean;
  readonly spark?: readonly number[];
  /** 读屏用的完整描述；视觉上的数字与走势线只是它的图形化。 */
  readonly speech: string;
}

const CARD_FRAMES: Readonly<Record<KpiKey, { label: string; icon: ReactNode; route: RouteId }>> = {
  online: { label: "在线终端", icon: <DesktopOutlined />, route: "terminals" },
  active: { label: "近 7 天活跃终端", icon: <BarChartOutlined />, route: "usage" },
  requests: { label: "今日请求", icon: <SendOutlined />, route: "usage" },
  tokens: { label: "今日 Token", icon: <ThunderboltOutlined />, route: "usage" },
  errors: { label: "今日失败率", icon: <DashboardOutlined />, route: "usage" },
};

function deltaText({ kind, percent }: RequestDelta): string {
  switch (kind) {
    case "up":
      return `较昨日 ↑ ${percent}%`;
    case "down":
      return `较昨日 ↓ ${percent}%`;
    case "flat":
      return "较昨日持平";
    case "new":
      return "昨日没有请求";
    case "none":
      return "近两天没有请求";
  }
}

/** 数据块还没读到时的卡片：加载中显示省略号，失败显示破折号与原因。 */
function unavailable(key: KpiKey, failed: boolean): KpiCardModel {
  return {
    key,
    value: failed ? "—" : "…",
    hint: failed ? "读取失败" : undefined,
    speech: `${CARD_FRAMES[key].label}${failed ? "读取失败" : "加载中"}`,
  };
}

function onlineCard(state: TerminalsState): KpiCardModel {
  if (!state.data) return unavailable("online", state.error !== undefined);
  const registered = state.data.terminals.length;
  const online = state.data.terminals.filter((terminal) => terminal.online).length;
  return {
    key: "online",
    value: String(online),
    unit: `/ ${registered}`,
    hint: `${registered - online} 台离线`,
    speech: `在线终端 ${online} 台，已登记 ${registered} 台`,
  };
}

function activeCard(state: AsyncState<UsageView>): KpiCardModel {
  if (!state.data) return unavailable("active", state.error !== undefined);
  return {
    key: "active",
    value: formatNumber(state.data.total),
    hint: "近 7 天上报过请求",
    speech: `近 7 天活跃终端 ${state.data.total} 台`,
  };
}

function usageCards(series: readonly DailyPoint[] | undefined, failed: boolean): KpiCardModel[] {
  const today = series?.at(-1);
  const yesterday = series?.at(-2);
  if (!series || !today || !yesterday) {
    return (["requests", "tokens", "errors"] as const).map((key) => unavailable(key, failed));
  }
  const delta = deltaText(requestDelta(today.requestCount, yesterday.requestCount));
  const rate = formatPercent(errorRateOf(today));
  const warn = isErrorRateElevated(today);
  return [
    {
      key: "requests",
      value: formatNumber(today.requestCount),
      hint: delta,
      spark: series.map((point) => point.requestCount),
      speech: `今日请求 ${today.requestCount} 次，${delta}`,
    },
    {
      key: "tokens",
      value: formatCompactNumber(today.totalTokens),
      hint: `输入 ${formatCompactNumber(today.inputTokens)} · 输出 ${formatCompactNumber(today.outputTokens)}`,
      spark: series.map((point) => point.totalTokens),
      speech: `今日 Token ${formatNumber(today.totalTokens)}，输入 ${formatNumber(today.inputTokens)}，输出 ${formatNumber(today.outputTokens)}`,
    },
    {
      key: "errors",
      value: rate,
      hint: `失败 ${today.errorCount} / 请求 ${today.requestCount}`,
      warn,
      spark: series.map(errorRateOf),
      speech: `今日失败率 ${rate}，失败 ${today.errorCount} 次，请求 ${today.requestCount} 次${warn ? "，偏高" : ""}`,
    },
  ];
}

interface KpiCardsProps {
  terminals: TerminalsState;
  terminalUsage: AsyncState<UsageView>;
  series: readonly DailyPoint[] | undefined;
  usageFailed: boolean;
  onNavigate: (route: RouteId) => void;
}

/** 五张指标卡：终端在线与活跃、今日请求、Token 与失败率；趋势类带 7 日迷你走势，整张卡可跳转。 */
export function KpiCards({
  terminals,
  terminalUsage,
  series,
  usageFailed,
  onNavigate,
}: KpiCardsProps) {
  const cards = [
    onlineCard(terminals),
    activeCard(terminalUsage),
    ...usageCards(series, usageFailed),
  ];
  return (
    <div className="kpi-grid" role="group" aria-label="核心指标">
      {cards.map((card) => {
        const { label, icon, route } = CARD_FRAMES[card.key];
        return (
          <button
            key={card.key}
            type="button"
            className={card.warn ? "kpi-card kpi-card--warn" : "kpi-card"}
            onClick={() => onNavigate(route)}
          >
            <span className="sr-only">{card.speech}</span>
            <span className="kpi-card__body" aria-hidden>
              <span className="kpi-card__head">
                <span className="kpi-card__label">{label}</span>
                <span className="kpi-card__icon">{icon}</span>
              </span>
              <span className="kpi-card__main">
                <span className="kpi-card__value numeric">
                  {card.value}
                  {card.unit ? <span className="kpi-card__unit">{card.unit}</span> : null}
                </span>
                {card.spark ? <Sparkline values={card.spark} /> : null}
              </span>
              <span className="kpi-card__hint">{card.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
