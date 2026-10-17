import { z } from "zod";

const metric = z.number().int().min(0).max(1_000_000_000_000);
/** 内网最小统计合同：严格拒绝消息、路径、密钥等额外字段。 */
export const hubUsageEventSchema = z
  .object({
    eventId: z.string().min(1).max(256),
    revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    providerId: z.string().min(1).max(256),
    modelId: z.string().min(1).max(256),
    status: z.enum(["completed", "error", "cancelled"]),
    startedAt: z.number().int().min(0).max(8_640_000_000_000_000),
    durationMs: metric,
    timeToFirstTokenMs: metric.nullable(),
    inputTokens: metric,
    outputTokens: metric,
    reasoningTokens: metric,
    cacheReadTokens: metric,
    cacheWriteTokens: metric,
    totalTokens: metric,
    retryCount: metric,
  })
  .strict();

export type HubUsageEvent = z.infer<typeof hubUsageEventSchema>;
export interface HubUsageBatchEntry {
  readonly localId: string;
  readonly event: HubUsageEvent;
}
export interface HubUsageDeliveryPort {
  readHubUsageBatch(endpointOrigin: string): Promise<readonly HubUsageBatchEntry[]>;
  acknowledgeHubUsageBatch(
    batch: readonly HubUsageBatchEntry[],
    endpointOrigin: string,
  ): Promise<void>;
}
