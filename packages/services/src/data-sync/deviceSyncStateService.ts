import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { DeviceSyncResult, DeviceSyncState } from "@tcode/shared";
import { updateJsonObjectFile, withAtomicFileLock } from "#src/fs/atomicFileUtils.js";
import type { IDeviceSyncStateService } from "./contract.js";

const RESULTS = new Set<DeviceSyncResult>(["success", "partial", "failed"]);
function parseStates(value: unknown): Record<string, DeviceSyncState> {
  const devices =
    value && typeof value === "object" ? (value as Record<string, unknown>).devices : undefined;
  if (!devices || typeof devices !== "object") return {};
  const states: Record<string, DeviceSyncState> = {};
  for (const [identity, raw] of Object.entries(devices)) {
    const state = raw as Partial<DeviceSyncState> | null;
    if (
      state &&
      typeof state.lastSyncAt === "number" &&
      RESULTS.has(state.lastResult as DeviceSyncResult)
    )
      states[identity] = { lastSyncAt: state.lastSyncAt, lastResult: state.lastResult! };
  }
  return states;
}

/** 同步结果唯一文件owner；既有hostIdentity分桶，锁覆盖多窗口Host的完整读改写。 */
export function createDeviceSyncStateService(options: {
  filePath: string;
  now?: () => number;
}): IDeviceSyncStateService {
  const now = options.now ?? Date.now;
  return {
    async getDeviceSyncStates() {
      try {
        return parseStates(JSON.parse(await readFile(options.filePath, "utf8")));
      } catch {
        return {};
      } // 只读展示降级不写回，损坏文件由严格写入口拒绝。
    },
    async recordDeviceSyncResult(params) {
      if (!params.hostIdentity.trim() || !RESULTS.has(params.result))
        throw new Error("同步结果的主机身份或结果无效");
      const state: DeviceSyncState = { lastSyncAt: now(), lastResult: params.result };
      await mkdir(dirname(options.filePath), { recursive: true });
      await withAtomicFileLock(options.filePath, () =>
        updateJsonObjectFile(options.filePath, (current) => ({
          ...current,
          version: 1,
          devices: { ...parseStates(current), [params.hostIdentity]: state },
        })),
      );
      return state;
    },
  };
}
