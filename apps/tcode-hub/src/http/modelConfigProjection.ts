import { projectHubImageSettings } from "@tcode/shared/hub-model-settings";
import type { HubModelConfigSnapshot } from "../contract.js";

/** 新旧 strict 客户端共享同一快照，只按显式能力声明缩减传输字段。 */
export function projectClientModelSnapshot(
  snapshot: HubModelConfigSnapshot,
  imageCapability: string | undefined,
  parameterCapability: string | undefined,
): HubModelConfigSnapshot {
  if (parameterCapability === "model-parameters-v1") return snapshot;
  return {
    ...snapshot,
    presets: snapshot.presets.map(({ modelSettings, ...preset }) => {
      const images =
        imageCapability === "image-count-limit-v1"
          ? projectHubImageSettings(modelSettings ?? {})
          : {};
      return { ...preset, ...(Object.keys(images).length ? { modelSettings: images } : {}) };
    }),
  };
}
