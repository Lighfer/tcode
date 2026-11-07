import type { ModelCatalogEntry, ModelSelection } from "@tcode/contracts";
import {
  MODEL_FALLBACK_CHAIN_LIMIT,
  normalizeModelFallbackChain,
  type ModelFallbackRef,
} from "@tcode/shared";

const FAILOVER_REASONS = new Set([
  "timeout",
  "stream_idle_timeout",
  "stale_connection",
  "rate_limited",
  "provider_overloaded",
  "server_error",
]);

const BLOCKING_REASONS = new Set([
  "auth_failed",
  "auth_refresh",
  "cancelled",
  "context_exceeded",
  "invalid_request",
  "provider_not_configured",
  "proxy_error",
  "tls_error",
]);

const CODE_TO_REASON: Record<string, string> = {
  model_rate_limited: "rate_limited",
  model_request_timeout: "timeout",
};

export function modelFallbackKey(ref: ModelFallbackRef): string {
  return `${ref.providerId}\n${ref.modelId}`;
}

export function readModelFailoverReason(error: unknown): string | null {
  const signal = readFailoverSignal(error);
  if (!signal) return null;
  if (signal.reason && BLOCKING_REASONS.has(signal.reason)) return null;
  if (signal.reason && FAILOVER_REASONS.has(signal.reason)) return signal.reason;
  if (signal.reason) return null;
  return reasonFromStatusCode(signal.statusCode);
}

export function selectNextModelFallback(input: {
  current: ModelFallbackRef;
  chain: readonly ModelFallbackRef[];
  tried: readonly ModelFallbackRef[];
}): ModelFallbackRef | null {
  const skipped = new Set([
    modelFallbackKey(input.current),
    ...input.tried.map((item) => modelFallbackKey(item)),
  ]);
  for (const candidate of normalizeModelFallbackChain(input.chain)) {
    if (skipped.has(modelFallbackKey(candidate))) continue;
    return candidate;
  }
  return null;
}

export { MODEL_FALLBACK_CHAIN_LIMIT, normalizeModelFallbackChain };

/**
 * 备用模型沿用主模型的思考档位；备用模型不支持该档位时取它声明的最高档，
 * 与用户主动选模型时补齐档位的规则一致。备用模型没有声明任何档位时返回 undefined。
 */
export function pickFallbackReasoningLevel(input: {
  primaryLevel: string | undefined;
  backupLevels: readonly string[];
}): string | undefined {
  if (input.primaryLevel !== undefined && input.backupLevels.includes(input.primaryLevel)) {
    return input.primaryLevel;
  }
  return input.backupLevels.at(-1);
}

/** 一次备用模型启用的计划：交给模型工厂的选型，以及目录里已能确认的不可用原因。 */
export interface FallbackSelectionPlan {
  /**
   * 完整选型。模型工厂要求选型必须带思考档位，缺档位会直接拒绝创建；
   * 备用链只保存供应商与模型，修复前正是因为没有补档位，备用模型一次都没有启用成功。
   */
  selection: ModelSelection;
  /** 补齐后的实际档位，日志与会话事件使用同一个值。 */
  reasoningLevel: string | undefined;
  /** 目录已确认备用模型不可用时的中文原因；存在时不应再尝试创建。 */
  unavailableReason?: string;
}

/**
 * 为备用模型生成启用选型。
 * `catalog` 是 `ModelCatalogPort.listModels()` 的现读视图；宿主没有提供目录端口时为 undefined，
 * 此时只能沿用主模型当前档位，备用模型是否接受由创建结果判断。
 */
export function planFallbackSelection(input: {
  target: ModelFallbackRef;
  primaryReasoningLevel: string | undefined;
  catalog: readonly ModelCatalogEntry[] | undefined;
}): FallbackSelectionPlan {
  const { target, primaryReasoningLevel, catalog } = input;
  const entry = catalog?.find(
    (item) => item.providerId === target.providerId && item.modelId === target.modelId,
  );
  const reasoningLevel = entry
    ? pickFallbackReasoningLevel({
        primaryLevel: primaryReasoningLevel,
        backupLevels: entry.reasoningLevels,
      })
    : primaryReasoningLevel;
  const selection: ModelSelection = {
    providerId: target.providerId,
    modelId: target.modelId,
    ...(reasoningLevel === undefined ? {} : { options: { reasoningLevel } }),
  };

  if (catalog && !entry) {
    return {
      selection,
      reasoningLevel,
      unavailableReason: "不在当前可选的模型列表中，可能已被删除或停用",
    };
  }
  if (entry?.disabledReason) {
    return {
      selection,
      reasoningLevel,
      unavailableReason: `当前不可选用（${entry.disabledReason}）`,
    };
  }
  return { selection, reasoningLevel };
}

/** 链里一个无法启用的备用模型及原因。 */
export interface FallbackFailure {
  providerId: string;
  modelId: string;
  reason: string;
}

/** 汇总链里每个无法启用的备用模型，作为追加到原错误消息末尾的一行提示。 */
export function formatFallbackFailureNote(failures: readonly FallbackFailure[]): string {
  const items = failures.map((item) => `${item.providerId}/${item.modelId}（${item.reason}）`);
  return `备用模型未能启用：${items.join("；")}`;
}

/**
 * 把备用模型无法启用的原因追加到最终要展示的错误消息末尾，同一条提示只追加一次。
 * 非 Error 值没有可写的 message，保持原样；不能为了提示另抛错误掩盖原失败。
 */
export function appendFallbackFailureNote(error: unknown, note: string): void {
  if (!(error instanceof Error)) return;
  if (error.message.includes(note)) return;
  error.message = `${error.message}\n${note}`;
}

function reasonFromStatusCode(statusCode: number | undefined): string | null {
  if (statusCode === 429) return "rate_limited";
  if (statusCode === 408 || statusCode === 504) return "timeout";
  if (typeof statusCode === "number" && statusCode >= 500 && statusCode <= 599) {
    return "server_error";
  }
  return null;
}

function readFailoverSignal(error: unknown): { reason?: string; statusCode?: number } | null {
  let current: unknown = error;
  const seen = new Set<object>();
  for (let depth = 0; depth < 8; depth += 1) {
    if (!current || typeof current !== "object" || seen.has(current)) break;
    seen.add(current);
    const record = current as {
      cause?: unknown;
      code?: unknown;
      context?: unknown;
      error?: unknown;
      lastError?: unknown;
    };
    const context =
      record.context && typeof record.context === "object"
        ? (record.context as { code?: unknown; reason?: unknown; statusCode?: unknown })
        : undefined;
    const code = typeof record.code === "string" ? record.code : context?.code;
    const reason =
      readReason(context?.reason) ??
      readReason(typeof code === "string" ? CODE_TO_REASON[code] : undefined);
    const statusCode =
      typeof context?.statusCode === "number" && Number.isFinite(context.statusCode)
        ? context.statusCode
        : undefined;
    if (reason || statusCode !== undefined) {
      return { ...(reason ? { reason } : {}), ...(statusCode !== undefined ? { statusCode } : {}) };
    }
    const next = record.cause ?? record.lastError ?? record.error;
    if (!next || next === current) break;
    current = next;
  }
  return null;
}

function readReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const reason = value.trim();
  return reason.length > 0 ? reason : undefined;
}
