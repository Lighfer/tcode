import type { IDataSyncCategoryService } from "@tcode/services";
import type { DataSyncWorkspaceMapping } from "@tcode/shared";
import { compareDataSyncItems, selectDataSyncHashRequests } from "../domain/compare.js";
import {
  readHashCache,
  writeHashCache,
  workspaceParam,
  type HashCache,
} from "../domain/dialogState.js";

/** 通过原服务并行读两端列表和必要摘要；缓存仍由弹窗持有，代际失效明确返回undefined。 */
export async function readDataSyncComparison(input: {
  source: IDataSyncCategoryService<unknown>;
  target: IDataSyncCategoryService<unknown>;
  sourceCache: HashCache;
  targetCache: HashCache;
  workspace?: DataSyncWorkspaceMapping;
  isCurrent(): boolean;
}) {
  const [sourceList, targetList] = await Promise.all([
    input.source.listSyncItems(),
    input.target.listSyncItems(),
  ]);
  if (!input.isCurrent()) return undefined;
  const requests = selectDataSyncHashRequests(
    sourceList.items,
    targetList.items,
    targetList.importBlockedReason,
  );
  const sourceCached = readHashCache(input.sourceCache, sourceList.items, requests.sourceKeys);
  const targetCached = readHashCache(input.targetCache, targetList.items, requests.targetKeys);
  const [sourceHashes, targetHashes] = await Promise.all([
    sourceCached.missing.length > 0
      ? input.source.getSyncContentHashes({
          keys: sourceCached.missing,
          targetHomeDir: targetList.homeDir,
          ...workspaceParam(input.workspace),
        })
      : Promise.resolve({ hashes: {} }),
    targetCached.missing.length > 0
      ? input.target.getSyncContentHashes({ keys: targetCached.missing })
      : Promise.resolve({ hashes: {} }),
  ]);
  if (!input.isCurrent()) return undefined;
  writeHashCache(input.sourceCache, sourceList.items, sourceHashes.hashes);
  writeHashCache(input.targetCache, targetList.items, targetHashes.hashes);
  const rows = compareDataSyncItems({
    sourceItems: sourceList.items,
    targetItems: targetList.items,
    sourceHashes: { ...sourceCached.hashes, ...sourceHashes.hashes },
    targetHashes: { ...targetCached.hashes, ...targetHashes.hashes },
    targetBlockedReason: targetList.importBlockedReason,
  });
  return { rows, sourceList, targetList };
}
