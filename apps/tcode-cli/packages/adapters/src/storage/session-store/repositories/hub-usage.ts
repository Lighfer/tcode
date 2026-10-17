import type { DatabaseSync } from "node:sqlite";
import { hubUsageEventSchema, type HubUsageBatchEntry } from "@tcode/shared";

export async function readHubUsageBatch(
  db: DatabaseSync,
  endpointOrigin: string,
): Promise<HubUsageBatchEntry[]> {
  const rows = db
    .prepare(`SELECT m.id, m.hub_revision, provider_id, model_id, status, started_at, duration_ms,
    time_to_first_token_ms, input_tokens, output_tokens, reasoning_tokens, cache_read_input_tokens,
    cache_creation_input_tokens, computed_total_tokens, retry_count FROM model_usage m
    LEFT JOIN model_usage_hub_delivery d ON d.model_usage_id = m.id AND d.endpoint_origin = ?
    WHERE m.hub_revision > COALESCE(d.revision, 0) AND status IN ('completed', 'error', 'cancelled')
    ORDER BY started_at, m.id LIMIT 100`)
    .all(endpointOrigin) as unknown as Record<string, string | number | null>[];
  const metric = (value: string | number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(1_000_000_000_000, Math.max(0, Math.trunc(value)))
      : 0;
  return rows.map((row) => ({
    localId: String(row.id),
    event: hubUsageEventSchema.parse({
      eventId: row.id,
      revision: row.hub_revision,
      providerId: row.provider_id,
      modelId: row.model_id,
      status: row.status,
      startedAt: row.started_at,
      durationMs: metric(row.duration_ms),
      timeToFirstTokenMs:
        row.time_to_first_token_ms === null ? null : metric(row.time_to_first_token_ms),
      inputTokens: metric(row.input_tokens),
      outputTokens: metric(row.output_tokens),
      reasoningTokens: metric(row.reasoning_tokens),
      cacheReadTokens: metric(row.cache_read_input_tokens),
      cacheWriteTokens: metric(row.cache_creation_input_tokens),
      totalTokens: metric(row.computed_total_tokens),
      retryCount: metric(row.retry_count),
    }),
  }));
}

export async function acknowledgeHubUsageBatch(
  db: DatabaseSync,
  batch: readonly HubUsageBatchEntry[],
  endpointOrigin: string,
): Promise<void> {
  const update =
    db.prepare(`INSERT INTO model_usage_hub_delivery(model_usage_id, endpoint_origin, revision)
    SELECT id, ?, hub_revision FROM model_usage WHERE id = ? AND hub_revision = ?
    ON CONFLICT(model_usage_id, endpoint_origin) DO UPDATE SET revision = excluded.revision
    WHERE excluded.revision > model_usage_hub_delivery.revision`);
  db.exec("BEGIN");
  try {
    for (const entry of batch) update.run(endpointOrigin, entry.localId, entry.event.revision);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
