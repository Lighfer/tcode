/** 概览页的纯逻辑：把概览、终端与使用统计接口的数据整理成看板需要的序列、指标与待处理清单。 */
import type { HubOverview, TerminalEntry } from "../api/types.js";
import type { RouteId } from "../routes.js";
import { formatPercent } from "./format.js";
import { DEFAULT_OFFLINE_DAYS } from "./terminalRemoval.js";
import { beijingDate, DAY_MS } from "./usageFilters.js";

/** 概览展示的用量天数（含今天）。 */
const OVERVIEW_DAYS = 7;

/** 使用统计接口按日汇总的一行（`key` 为北京时间日期）。 */
interface DailyUsageRow {
  readonly key: string;
  readonly requestCount: number;
  readonly errorCount: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}

export interface DailyPoint {
  readonly day: string;
  readonly requestCount: number;
  readonly errorCount: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}

/** 以北京时间的今天为终点向前共 `days` 天；窗口内没有用量的日期记 0，窗口外的行忽略。 */
export function buildDailySeries(
  trend: readonly DailyUsageRow[],
  now: number,
  days = OVERVIEW_DAYS,
): DailyPoint[] {
  const byDay = new Map(trend.map((row) => [row.key, row]));
  return Array.from({ length: days }, (_, index) => {
    const day = beijingDate(now - (days - 1 - index) * DAY_MS);
    const found = byDay.get(day);
    return {
      day,
      requestCount: found?.requestCount ?? 0,
      errorCount: found?.errorCount ?? 0,
      inputTokens: found?.inputTokens ?? 0,
      outputTokens: found?.outputTokens ?? 0,
      totalTokens: found?.totalTokens ?? 0,
    };
  });
}

export type DeltaKind = "up" | "down" | "flat" | "new" | "none";

export interface RequestDelta {
  readonly kind: DeltaKind;
  /** 变化幅度的绝对值，四舍五入到整数百分点。 */
  readonly percent: number;
}

/** 今日请求数较昨日的涨跌：昨日为 0 时不能算比例，今日有请求记为新增，两天都没有则不显示。 */
export function requestDelta(today: number, yesterday: number): RequestDelta {
  if (yesterday === 0) return { kind: today > 0 ? "new" : "none", percent: 0 };
  const percent = Math.round(((today - yesterday) / yesterday) * 100);
  if (percent === 0) return { kind: "flat", percent: 0 };
  return { kind: percent > 0 ? "up" : "down", percent: Math.abs(percent) };
}

/** 失败率告警的下限：请求太少时一两次失败不代表异常。 */
const ERROR_RATE_MIN_REQUESTS = 20;
const ERROR_RATE_ALERT_RATIO = 0.1;

type ErrorSample = Pick<DailyPoint, "requestCount" | "errorCount">;

export function errorRateOf(sample: ErrorSample): number {
  return sample.requestCount === 0 ? 0 : sample.errorCount / sample.requestCount;
}

export function isErrorRateElevated(sample: ErrorSample): boolean {
  return (
    sample.requestCount >= ERROR_RATE_MIN_REQUESTS && errorRateOf(sample) >= ERROR_RATE_ALERT_RATIO
  );
}

export interface VersionShare {
  readonly version: string;
  readonly count: number;
  readonly ratio: number;
  /** 合并了多个较少使用的版本。 */
  readonly other?: true;
}

const OTHER_VERSIONS_LABEL = "其他";

/** 版本号按数字段比较，使 0.0.10 新于 0.0.9。 */
function compareVersionsDescending(left: string, right: string): number {
  return right.localeCompare(left, "en", { numeric: true });
}

/** 终端版本分布：台数多的在前、同数时新版本在前；超过 `maxItems` 个版本时把余下的合并为「其他」。 */
export function versionDistribution(
  terminals: readonly Pick<TerminalEntry, "appVersion">[],
  maxItems = 6,
): VersionShare[] {
  const counts = new Map<string, number>();
  for (const { appVersion } of terminals) counts.set(appVersion, (counts.get(appVersion) ?? 0) + 1);
  const total = terminals.length;
  const sorted = [...counts].sort(
    ([leftVersion, leftCount], [rightVersion, rightCount]) =>
      rightCount - leftCount || compareVersionsDescending(leftVersion, rightVersion),
  );
  const shares = (entries: typeof sorted): VersionShare[] =>
    entries.map(([version, count]) => ({ version, count, ratio: count / total }));
  if (sorted.length <= maxItems) return shares(sorted);
  const rest = sorted.slice(maxItems - 1);
  const restCount = rest.reduce((sum, [, count]) => sum + count, 0);
  return [
    ...shares(sorted.slice(0, maxItems - 1)),
    { version: OTHER_VERSIONS_LABEL, count: restCount, ratio: restCount / total, other: true },
  ];
}

/** 排行条的相对长度：以最大值为 1，全部为 0 时都是 0。 */
export function barRatios(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((value) => (max === 0 ? 0 : value / max));
}

/** 使用统计按模型汇总的键为「供应商 / 模型 ID」；模型 ID 自带斜杠（如 Qwen/Qwen3）不受影响。 */
export function splitModelKey(key: string): { providerId: string; modelId: string } {
  const separator = key.indexOf(" / ");
  return separator === -1
    ? { providerId: "", modelId: key }
    : { providerId: key.slice(0, separator), modelId: key.slice(separator + 3) };
}

export type OverviewBlockId = "overview" | "terminals" | "usage" | "skills";

const OVERVIEW_BLOCK_LABELS: Readonly<Record<OverviewBlockId, string>> = {
  overview: "概览数据",
  terminals: "终端数据",
  usage: "用量数据",
  skills: "技能数据",
};

export type AttentionSeverity = "error" | "warning" | "info";

export type AttentionAction =
  | { readonly label: string; readonly route: RouteId; readonly retry?: undefined }
  | { readonly label: string; readonly retry: OverviewBlockId; readonly route?: undefined };

export interface AttentionItem {
  readonly id: string;
  readonly severity: AttentionSeverity;
  readonly text: string;
  readonly action: AttentionAction;
}

export interface AttentionInput {
  readonly overview:
    | (Pick<HubOverview, "updateMetadataFiles" | "landingPageDeployed"> & {
        readonly counts: Pick<HubOverview["counts"], "providerPresets">;
      })
    | undefined;
  readonly terminals: readonly Pick<TerminalEntry, "online" | "lastSeenAt">[] | undefined;
  readonly today: DailyPoint | undefined;
  readonly failedBlocks: readonly OverviewBlockId[];
  readonly now: number;
}

const SEVERITY_RANK: Readonly<Record<AttentionSeverity, number>> = {
  error: 0,
  warning: 1,
  info: 2,
};

const OVERVIEW_BLOCK_ORDER: readonly OverviewBlockId[] = [
  "overview",
  "terminals",
  "usage",
  "skills",
];

/** 需要管理员处理的事项：按严重度排序，同级保持规则顺序；数据还没读到的规则不产生事项。 */
export function buildAttentionItems(input: AttentionInput): AttentionItem[] {
  const { overview, terminals, today, failedBlocks, now } = input;
  const items: AttentionItem[] = [];
  const add = (item: AttentionItem) => items.push(item);

  for (const block of OVERVIEW_BLOCK_ORDER) {
    if (!failedBlocks.includes(block)) continue;
    add({
      id: `block-${block}`,
      severity: "error",
      text: `${OVERVIEW_BLOCK_LABELS[block]}读取失败`,
      action: { label: "重试", retry: block },
    });
  }
  if (today && isErrorRateElevated(today)) {
    add({
      id: "high-error-rate",
      severity: "error",
      text: `今日失败率 ${formatPercent(errorRateOf(today))}（失败 ${today.errorCount} / 请求 ${today.requestCount}）`,
      action: { label: "查看用量", route: "usage" },
    });
  }
  if (overview?.counts.providerPresets === 0) {
    add({
      id: "no-presets",
      severity: "warning",
      text: "还没有模型配置，终端没有可直接使用的模型服务",
      action: { label: "去配置", route: "presets" },
    });
  }
  if (overview?.updateMetadataFiles.length === 0) {
    add({
      id: "no-update-index",
      severity: "warning",
      text: "更新索引未发布，终端无法检查更新",
      action: { label: "去发布", route: "updates" },
    });
  }
  if (terminals && terminals.length > 0 && !terminals.some((terminal) => terminal.online)) {
    add({
      id: "no-online-terminal",
      severity: "warning",
      text: `已登记 ${terminals.length} 台终端，当前没有在线终端`,
      action: { label: "查看终端", route: "terminals" },
    });
  }
  if (overview?.landingPageDeployed === false) {
    add({
      id: "no-landing-page",
      severity: "info",
      text: "分享查看页未部署，会话分享链接在浏览器中打不开",
      action: { label: "查看分享", route: "shares" },
    });
  }
  const staleCount =
    terminals?.filter((terminal) => now - terminal.lastSeenAt > DEFAULT_OFFLINE_DAYS * DAY_MS)
      .length ?? 0;
  if (staleCount > 0) {
    add({
      id: "stale-terminals",
      severity: "info",
      text: `${staleCount} 台终端超过 ${DEFAULT_OFFLINE_DAYS} 天未连接，可清理`,
      action: { label: "去清理", route: "terminals" },
    });
  }
  return items.sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity]);
}
