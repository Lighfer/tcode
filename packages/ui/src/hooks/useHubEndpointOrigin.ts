import { useCallback, useSyncExternalStore } from "react";
import type { IPlatformService } from "@tcode/shared";
import { useOptionalPlatform } from "./usePlatform.js";

interface OriginProjection {
  value?: string;
  generation: number;
  listeners: Set<() => void>;
  unsubscribe?: () => void;
}
const projections = new WeakMap<IPlatformService, OriginProjection>();
/** 图片仅消费宿主提供的端点投影；多个图标合并读取，不拥有第二条 Hub 网络路径。 */
export function useHubEndpointOrigin(): string | undefined {
  const platform = useOptionalPlatform();
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!platform?.getHubEndpointOrigin) return () => {};
      let state = projections.get(platform);
      if (!state) {
        state = { generation: 0, listeners: new Set() };
        projections.set(platform, state);
      }
      const current = state;
      const refresh = async () => {
        const generation = ++current.generation;
        try {
          const value = await platform.getHubEndpointOrigin!();
          if (generation !== current.generation || value === current.value) return;
          current.value = value;
          for (const changed of current.listeners) changed();
        } catch {
          /* 平台端口暂时不可用时保留投影，图标自行回退。 */
        }
      };
      current.listeners.add(listener);
      if (current.listeners.size === 1) {
        current.unsubscribe = platform.onHubMessageInboxChanged?.(() => void refresh());
        void refresh();
      }
      return () => {
        current.listeners.delete(listener);
        if (!current.listeners.size) {
          current.generation++;
          current.unsubscribe?.();
          current.unsubscribe = undefined;
        }
      };
    },
    [platform],
  );
  const snapshot = useCallback(
    () => (platform ? projections.get(platform)?.value : undefined),
    [platform],
  );
  return useSyncExternalStore(subscribe, snapshot, () => undefined);
}
