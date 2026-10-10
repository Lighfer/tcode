import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  parseClientConfigSnapshot,
  parsePublicPluginStoreOrder,
  type ApiClient,
  type ClientConfigSnapshot,
} from "@tcode/shared";
import { atomicWritePrivateTextFile } from "@tcode/shared/node";
import {
  abortableHubOperation,
  createTCodeBuiltinEndpointKey,
  normalizeTCodeBuiltinEndpointOrigin,
  readBoundedHubJson,
} from "@tcode/provider-node";
import type { IClientConfigService } from "./clientConfig.js";

export interface HubPublicConfigDependencies {
  apiClient: ApiClient;
  resolveEndpointOrigin: () => string | Promise<string>;
  cacheRoot?: string;
  now?: () => number;
  requestTimeoutMs?: number;
}
const empty = (): ClientConfigSnapshot => ({ pluginStoreOrder: null });
const configsEnvelope = z.object({
  code: z.literal(0),
  data: z.object({ configs: z.record(z.string(), z.unknown()).nullish() }).nullish(),
});
const cacheEnvelope = z
  .object({
    endpointOrigin: z.string(),
    snapshot: z.object({ pluginStoreOrder: z.unknown() }).strict(),
  })
  .strict();
interface Entry {
  value: ClientConfigSnapshot;
  expiresAt: number;
}

/** 原公开服务的唯一读取来源；只缓存业务排序投影，不承接个人或模型控制状态。 */
export function createHubPublicConfigReader(
  dependencies: HubPublicConfigDependencies,
): IClientConfigService {
  const cached = new Map<string, Entry>();
  const pending = new Map<string, Promise<ClientConfigSnapshot>>();
  const loading = new Map<string, Promise<Entry>>();
  const now = dependencies.now ?? Date.now;
  const endpoint = async () =>
    normalizeTCodeBuiltinEndpointOrigin(await dependencies.resolveEndpointOrigin());
  const cachePath = (origin: string) =>
    dependencies.cacheRoot
      ? join(dependencies.cacheRoot, `${createTCodeBuiltinEndpointKey(origin)}.json`)
      : null;
  const load = (origin: string): Promise<Entry> => {
    const current = cached.get(origin);
    if (current) return Promise.resolve(current);
    if (loading.has(origin)) return loading.get(origin)!;
    const reading = (async () => {
      const entry: Entry = { value: empty(), expiresAt: 0 };
      const path = cachePath(origin);
      if (path)
        try {
          const info = await stat(path);
          if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error("共享配置缓存过大");
          const text = await readFile(path, "utf8");
          if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new Error("共享配置缓存过大");
          const saved = cacheEnvelope.parse(JSON.parse(text));
          if (saved.endpointOrigin !== origin) throw new Error("共享配置缓存端点不匹配");
          entry.value = {
            pluginStoreOrder: parsePublicPluginStoreOrder(saved.snapshot.pluginStoreOrder),
          };
        } catch {
          /* 缓存异常不能影响目录或会话，后续合法请求仍可恢复。 */
        }
      cached.set(origin, entry);
      return entry;
    })().finally(() => loading.delete(origin));
    loading.set(origin, reading);
    return reading;
  };
  const currentProjection = async (origin: string, value: ClientConfigSnapshot) => {
    const selected = await endpoint();
    return structuredClone(selected === origin ? value : (await load(selected)).value);
  };
  const refresh = async (origin: string): Promise<ClientConfigSnapshot> => {
    const previous = await load(origin);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(dependencies.requestTimeoutMs ?? 3000, 1),
    );
    try {
      const response = await abortableHubOperation(
        dependencies.apiClient.request(`${origin}/api/v1/client/configs`, {
          method: "GET",
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
        }),
        controller.signal,
      );
      if (!response.ok) throw new Error("共享配置请求未成功");
      const payload = configsEnvelope.parse(await readBoundedHubJson(response, controller.signal));
      const next = parseClientConfigSnapshot(payload);
      next.pluginStoreOrder = parsePublicPluginStoreOrder(payload.data?.configs?.pluginStoreOrder);
      // 切换端点后迟到的回复不能写入当前来源，也不能被交给新端点的页面。
      if ((await endpoint()) !== origin) return currentProjection(origin, previous.value);
      const path = cachePath(origin);
      if (path)
        await atomicWritePrivateTextFile(
          path,
          JSON.stringify({ endpointOrigin: origin, snapshot: next }),
        );
      cached.set(origin, { value: next, expiresAt: now() + 30_000 });
      return currentProjection(origin, next);
    } catch {
      // Hub失联、非法回复或持久化失败属于预期旁路故障，保持同端点LKG且不触发UI告警。
      previous.expiresAt = now() + 30_000;
      return currentProjection(origin, previous.value);
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    async getSnapshot(options) {
      try {
        const origin = await endpoint();
        const entry = await load(origin);
        if (!options?.forceRefresh && entry.expiresAt > now())
          return currentProjection(origin, entry.value);
        let request = pending.get(origin);
        if (!request) {
          request = refresh(origin).finally(() => pending.delete(origin));
          pending.set(origin, request);
        }
        return structuredClone(await request);
      } catch {
        return empty();
      }
    },
  };
}
