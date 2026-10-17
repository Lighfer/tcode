import { z } from "zod";
import { hubUsageEventSchema, type HubUsageEvent } from "@tcode/shared";
import { validateTerminalSyncInput, type TerminalSyncInput } from "../store/terminals.js";

export interface UsageBatchInput {
  terminal: TerminalSyncInput;
  events: HubUsageEvent[];
}
export function parseUsageBatch(value: unknown): UsageBatchInput {
  const body = z
    .object({ terminal: z.unknown(), events: z.array(hubUsageEventSchema).min(1).max(100) })
    .strict()
    .parse(value);
  validateTerminalSyncInput(body.terminal);
  if (body.events.some((event) => event.startedAt > Date.now() + 86_400_000))
    throw new Error("用量记录时间不能晚于当前时间一天");
  if (new Set(body.events.map((event) => event.eventId)).size !== body.events.length)
    throw new Error("同一批次不能包含重复用量记录");
  return { terminal: body.terminal, events: body.events };
}

export const USAGE_GROUPS = [
  "day",
  "terminal",
  "model",
  "provider",
  "platform",
  "version",
] as const;
export type UsageGroup = (typeof USAGE_GROUPS)[number];
export const USAGE_SORTS = [
  "requestCount",
  "totalTokens",
  "inputTokens",
  "outputTokens",
  "durationMs",
  "averageDurationMs",
  "errorRate",
  "errorCount",
] as const;
export interface UsageQuery {
  from: number;
  to: number;
  groupBy: UsageGroup;
  sort: (typeof USAGE_SORTS)[number];
  order: "asc" | "desc";
  page: number;
  pageSize: number;
  terminalId?: string;
  modelId?: string;
  providerId?: string;
  platform?: string;
  appVersion?: string;
}
export function parseUsageQuery(query: Record<string, string>, now = Date.now()): UsageQuery {
  const today = new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
  const date = (input: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(input)) throw new Error("日期格式应为 YYYY-MM-DD");
    const utc = Date.parse(input + "T00:00:00Z");
    if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== input)
      throw new Error("日期不合法");
    return utc - 8 * 3_600_000;
  };
  const to = date(query.to ?? today) + 86_400_000;
  const from = query.from ? date(query.from) : to - 7 * 86_400_000;
  if (from >= to || to - from > 366 * 86_400_000) throw new Error("日期范围应为 1 至 366 天");
  const parsed = z
    .object({
      groupBy: z.enum(USAGE_GROUPS).default("terminal"),
      sort: z.enum(USAGE_SORTS).default("requestCount"),
      order: z.enum(["asc", "desc"]).default("desc"),
      page: z.coerce.number().int().min(1).max(1_000_000).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
      terminalId: z.uuid().optional(),
      modelId: z.string().min(1).max(256).optional(),
      providerId: z.string().min(1).max(256).optional(),
      platform: z.enum(["win32", "darwin", "linux", "web"]).optional(),
      appVersion: z.string().min(1).max(64).optional(),
    })
    .parse(
      Object.fromEntries(Object.entries(query).filter(([key]) => key !== "from" && key !== "to")),
    );
  return { ...parsed, from, to };
}
