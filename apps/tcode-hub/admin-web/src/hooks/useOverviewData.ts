import { useCallback, useState } from "react";
import { api } from "../api/endpoints.js";
import type { OverviewBlockId } from "../lib/overviewModel.js";
import {
  beijingDate,
  defaultUsageFilters,
  toUsageParams,
  type UsageGroup,
} from "../lib/usageFilters.js";
import { useAsync, type AsyncState } from "./useAsync.js";
import { useAutoRefresh } from "./useAutoRefresh.js";

/** 概览自动刷新的间隔。 */
const REFRESH_INTERVAL_MS = 30_000;
/** 排行只展示前几名。 */
export const RANKING_SIZE = 5;

export type UsageView = Awaited<ReturnType<typeof api.usage>>;

interface OverviewData {
  overview: AsyncState<Awaited<ReturnType<typeof api.overview>>>;
  terminals: AsyncState<Awaited<ReturnType<typeof api.terminals>>>;
  modelUsage: AsyncState<UsageView>;
  terminalUsage: AsyncState<UsageView>;
  skills: AsyncState<Awaited<ReturnType<typeof api.skills>>>;
  /** 最近一次读取失败的数据块；刷新失败时旧数据仍保留显示。 */
  failedBlocks: OverviewBlockId[];
  /** 最近一次刷新发起的时刻，供「多久未连接」等相对时间判断使用。 */
  now: number;
  loading: boolean;
  reload: () => void;
  reloadBlock: (block: OverviewBlockId) => void;
}

/** 以 `today`（北京时间日期）为终点的近 7 天，按维度汇总请求数前几名；同一响应也带每日趋势。 */
function topUsageParams(groupBy: UsageGroup, today: string): URLSearchParams {
  const todayStart = Date.parse(`${today}T00:00:00+08:00`);
  return toUsageParams({ ...defaultUsageFilters(todayStart), groupBy, pageSize: RANKING_SIZE });
}

/**
 * 概览的五份数据各自独立读取、各自失败：概览、终端、按模型与按终端的近 7 天用量、技能市场。
 * 每 30 秒自动刷新；北京时间跨日后用量范围随之前移。
 */
export function useOverviewData(): OverviewData {
  const [now, setNow] = useState(() => Date.now());
  const today = beijingDate(now);
  const loadModelUsage = useCallback(() => api.usage(topUsageParams("model", today)), [today]);
  const loadTerminalUsage = useCallback(
    () => api.usage(topUsageParams("terminal", today)),
    [today],
  );
  const overview = useAsync(api.overview);
  const terminals = useAsync(api.terminals);
  const modelUsage = useAsync(loadModelUsage);
  const terminalUsage = useAsync(loadTerminalUsage);
  const skills = useAsync(api.skills);

  const reload = () => {
    setNow(Date.now());
    overview.reload();
    terminals.reload();
    modelUsage.reload();
    terminalUsage.reload();
    skills.reload();
  };
  const reloadBlock = (block: OverviewBlockId) => {
    if (block === "overview") overview.reload();
    else if (block === "terminals") terminals.reload();
    else if (block === "skills") skills.reload();
    else {
      modelUsage.reload();
      terminalUsage.reload();
    }
  };
  // 自动刷新只重新读取已经返回的数据块：Hub 变慢时，仍在读取的块不会再叠加一次请求；
  // 手动刷新（reload）与单块重试（reloadBlock）不受此限制。
  const blocks = [overview, terminals, modelUsage, terminalUsage, skills];
  const allBlocksLoading = blocks.every((block) => block.loading);
  const refreshIdleBlocks = () => {
    setNow(Date.now());
    for (const block of blocks) {
      if (!block.loading) block.reload();
    }
  };
  useAutoRefresh(refreshIdleBlocks, REFRESH_INTERVAL_MS, allBlocksLoading);

  const failedBlocks: OverviewBlockId[] = [];
  if (overview.error !== undefined) failedBlocks.push("overview");
  if (terminals.error !== undefined) failedBlocks.push("terminals");
  if (modelUsage.error !== undefined || terminalUsage.error !== undefined)
    failedBlocks.push("usage");
  if (skills.error !== undefined) failedBlocks.push("skills");

  return {
    overview,
    terminals,
    modelUsage,
    terminalUsage,
    skills,
    failedBlocks,
    now,
    loading:
      overview.loading ||
      terminals.loading ||
      modelUsage.loading ||
      terminalUsage.loading ||
      skills.loading,
    reload,
    reloadBlock,
  };
}
