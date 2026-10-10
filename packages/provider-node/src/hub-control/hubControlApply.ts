import type { HubControlCache, HubControlReply } from "./hubControlProtocol.js";
import { projectHubImageSettings } from "@tcode/shared/hub-model-settings";

function matchesPreviousCapability(
  state: HubControlCache,
  models: NonNullable<HubControlReply["models"]>,
) {
  if (state.modelCapabilities === "model-parameters-v1") return false;
  const projected = {
    ...models,
    presets: models.presets.map(({ modelSettings, ...preset }) => {
      const images =
        state.modelCapabilities === "image-count-limit-v1"
          ? projectHubImageSettings(modelSettings ?? {})
          : {};
      return { ...preset, ...(Object.keys(images).length ? { modelSettings: images } : {}) };
    }),
  };
  // 能力升级只补原协议不可见字段，既有连接与图片规则仍须逐字一致。
  return JSON.stringify(projected) === JSON.stringify(state.models);
}

export function applyHubControlReply(
  state: HubControlCache,
  reply: HubControlReply,
  acknowledgedIds: readonly string[],
): HubControlCache {
  const current = state.models;
  if (
    !reply.models &&
    (!current ||
      reply.modelVersion.instanceId !== current.instanceId ||
      reply.modelVersion.revision !== current.revision)
  )
    throw new Error("Hub 控制响应未提供所需模型快照");
  if (reply.models && current?.instanceId === reply.models.instanceId) {
    if (reply.models.revision < current.revision) throw new Error("Hub 模型版本已过期");
    if (
      reply.models.revision === current.revision &&
      JSON.stringify(reply.models) !== JSON.stringify(current) &&
      !matchesPreviousCapability(state, reply.models)
    )
      throw new Error("Hub 同一版本模型内容不一致");
  }
  const acked = new Set(acknowledgedIds);
  const messages = state.messages.map((message) =>
    acked.has(message.id) ? { ...message, acknowledged: true } : message,
  );
  const seen = new Map(messages.map((message) => [message.id, message]));
  for (const message of reply.messages) {
    const existing = seen.get(message.id);
    if (existing) {
      if (
        existing.title !== message.title ||
        existing.body !== message.body ||
        existing.sequence !== message.sequence ||
        existing.createdAt !== message.createdAt ||
        existing.expiresAt !== message.expiresAt
      )
        throw new Error("Hub 重复消息内容不一致");
    } else if (message.expiresAt > reply.serverTime) {
      const record = {
        ...message,
        endpointOrigin: state.endpointOrigin,
        receivedAt: Date.now(),
        presentedAt: null,
        readAt: null,
        acknowledged: false,
      };
      messages.push(record);
      seen.set(message.id, record);
    }
  }
  return {
    ...state,
    ...(reply.models ? { modelCapabilities: "model-parameters-v1" as const } : {}),
    models: reply.models ?? current,
    messages,
  };
}
