import type {
  DataSyncImportItem,
  DataSyncListItem,
  DataSyncListResult,
  DataSyncWorkspaceMapping,
  DeviceSyncResult,
} from "@tcode/shared";

import type { DataSyncCategoryId } from "@/data-sync/contract.js";

import { type DataSyncRow } from "@/data-sync/domain/compare.js";

/** 写权限预检超时，与旧同步弹窗一致。 */
export const DATA_SYNC_PREFLIGHT_TIMEOUT_MS = 15_000;

export type DataSyncPushState = "idle" | "pushing" | "done" | "failed";

export interface DataSyncItemError {
  status: "failed" | "conflict";
  message?: string;
}

export interface DataSyncCategoryView {
  id: DataSyncCategoryId;
  phase: "loading" | "ready" | "error";
  error?: string;
  rows: DataSyncRow[];
  localCount: number;
  remoteCount: number;
  /** 最近一次加载的两端条目 key（含各端独有项），供其他分类的依赖提示使用；只在 phase 为 ready 时有效。 */
  sourceKeys: ReadonlySet<string>;
  targetKeys: ReadonlySet<string>;
  selected: ReadonlySet<string>;
  push: DataSyncPushState;
  /** 分类整体失败（预检、RPC、断线）的原因；`offline` 表示推送中设备断开。 */
  pushError?: string;
  itemErrors: Readonly<Record<string, DataSyncItemError>>;
  failedCount: number;
  /** 推送中当前可「停止」的项（marketplace 插件的远端 add / install 阶段）。 */
  stoppable: ReadonlySet<string>;
}

export type DataSyncPushAllState = "idle" | "pushing" | "done";

export interface PushOutcome {
  succeeded: number;
  failed: number;
}

/** 一次推送（单个分类或推送全部）。断线时被作废，迟到结果按 session 身份丢弃。 */
export interface PushSession {
  kind: "category" | "all";
  outcomes: PushOutcome[];
  activeCategory?: DataSyncCategoryId;
  remoteSessionId: string;
  onPushFinished(result: DeviceSyncResult): void | Promise<void>;
}

/** 旧连接推送仅中止其UI发布，不把晚到操作误当作新目标的失败。 */
export class StalePushError extends Error {}

export const DATA_SYNC_OFFLINE_ERROR = "offline";
export const DATA_SYNC_PREFLIGHT_TIMEOUT_ERROR = "preflight-timeout";

export function createInitialView(id: DataSyncCategoryId): DataSyncCategoryView {
  return {
    id,
    phase: "loading",
    rows: [],
    localCount: 0,
    remoteCount: 0,
    sourceKeys: new Set(),
    targetKeys: new Set(),
    selected: new Set(),
    push: "idle",
    itemErrors: {},
    failedCount: 0,
    stoppable: new Set(),
  };
}

/** 比较结果只派生列表投影；首次采用默认选择，刷新保留仍可选的失败/重试项。 */
export function withCategoryComparison(
  view: DataSyncCategoryView,
  comparison: {
    rows: DataSyncRow[];
    sourceList: DataSyncListResult;
    targetList: DataSyncListResult;
  },
  mode: "initial" | "refresh",
): DataSyncCategoryView {
  const { rows, sourceList, targetList } = comparison;
  const selectable = new Set(rows.filter((row) => row.selectable).map((row) => row.key));
  return {
    ...view,
    phase: "ready",
    error: undefined,
    rows,
    localCount: sourceList.items.length,
    remoteCount: targetList.items.length,
    sourceKeys: new Set(sourceList.items.map((item) => item.key)),
    targetKeys: new Set(targetList.items.map((item) => item.key)),
    selected:
      mode === "initial"
        ? new Set(rows.filter((row) => row.defaultSelected).map((row) => row.key))
        : new Set([...view.selected].filter((key) => selectable.has(key))),
  };
}

function signatureOf(item: DataSyncListItem): string {
  return item.signature ? `${item.signature.fileCount}:${item.signature.totalBytes}` : "";
}

export type HashCache = Map<string, { signature: string; hash: string }>;

/** 缓存仍由调用方弹窗持有，此处只取得该分类的摘要桶。 */
export function cacheFor(
  store: Map<DataSyncCategoryId, HashCache>,
  id: DataSyncCategoryId,
): HashCache {
  let cache = store.get(id);
  if (!cache) {
    cache = new Map();
    store.set(id, cache);
  }
  return cache;
}

/**
 * 弹窗内缓存（性能措施 5）：签名不变的项复用上次的哈希；推送涉及的目标项在推送后失效。
 * 没有签名的条目（JSON 类，例如 MCP）哈希很便宜，不进缓存：否则签名恒为空，本机编辑后仍会命中旧哈希。
 * 返回缓存命中的哈希和仍需向服务请求的 key。
 */
export function readHashCache(
  cache: HashCache,
  items: readonly DataSyncListItem[],
  keys: readonly string[],
): { hashes: Record<string, string>; missing: string[] } {
  const signatureByKey = new Map(items.map((item) => [item.key, signatureOf(item)]));
  const hashes: Record<string, string> = {};
  const missing: string[] = [];
  for (const key of keys) {
    const signature = signatureByKey.get(key);
    const cached = signature ? cache.get(key) : undefined;
    if (cached && cached.signature === signature) hashes[key] = cached.hash;
    else missing.push(key);
  }
  return { hashes, missing };
}

export function writeHashCache(
  cache: HashCache,
  items: readonly DataSyncListItem[],
  hashes: Readonly<Record<string, string>>,
): void {
  const signatureByKey = new Map(items.map((item) => [item.key, signatureOf(item)]));
  for (const [key, hash] of Object.entries(hashes)) {
    const signature = signatureByKey.get(key);
    if (signature) cache.set(key, { signature, hash });
  }
}

export function toImportItem(row: DataSyncRow): DataSyncImportItem {
  return {
    key: row.key,
    mode: row.importMode ?? "createOnly",
    ...(row.expectedTargetHash ? { expectedTargetHash: row.expectedTargetHash } : {}),
  };
}

export function workspaceParam(workspace: DataSyncWorkspaceMapping | undefined): {
  workspace?: DataSyncWorkspaceMapping;
} {
  return workspace ? { workspace } : {};
}
