import type { ApiClient } from "@tcode/shared";
import { atomicWritePrivateTextFile } from "@tcode/shared/node";
import {
  abortableHubOperation,
  createTCodeBuiltinEndpointKey,
  normalizeTCodeBuiltinEndpointOrigin,
  readBoundedHubJson,
} from "@tcode/provider-node";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { TCODE_CLIENT_SCENES_URL } from "../providers/api/apiEndpoints.js";
import type { ClientScenesResponse, IClientScenesService } from "./clientScenes.js";

const localized = z.record(z.string(), z.string());
const consumedOptions = z.record(
  z.string(),
  z
    .object({
      items: z
        .array(
          z
            .object({
              id: z.string().min(1),
              type: z.string().optional(),
              contents: localized,
              labels: localized,
              defaults: z.record(z.string(), z.array(z.string())).optional(),
              on_finish: z.string().nullable().optional(),
              img: z.string().nullable().optional(),
            })
            .passthrough(),
        )
        .optional(),
    })
    .passthrough(),
);

const responseSchema = z
  .object({
    code: z.literal(0),
    msg: z.string(),
    data: z.array(
      z
        .object({
          namespace: z.string(),
          scene: z.string(),
          options: z.record(z.string(), z.unknown()),
          created_at: z.number().optional(),
          updated_at: z.number().optional(),
        })
        .passthrough()
        .refine(
          (scene) =>
            !["draft-suggestion", "scheduled-task"].includes(scene.scene) ||
            consumedOptions.safeParse(scene.options).success,
        ),
    ),
  })
  .passthrough();
const empty = (): ClientScenesResponse => ({ code: 0, msg: "ok", data: [] });

export function createClientScenesService(dependencies: {
  apiClient: ApiClient;
  cacheRoot?: string;
  resolveEndpointOrigin?: () => string | Promise<string>;
  requestTimeoutMs?: number;
}): IClientScenesService {
  const cached = new Map<string, ClientScenesResponse>();
  const inflight = new Map<string, Promise<ClientScenesResponse>>();
  const endpoint = async () =>
    normalizeTCodeBuiltinEndpointOrigin(
      (await dependencies.resolveEndpointOrigin?.()) ?? new URL(TCODE_CLIENT_SCENES_URL).origin,
    );
  const cachePath = (origin: string) =>
    dependencies.cacheRoot
      ? join(dependencies.cacheRoot, `${createTCodeBuiltinEndpointKey(origin)}.json`)
      : null;
  const snapshot = async (origin: string) => {
    if (cached.has(origin)) return cached.get(origin)!;
    const path = cachePath(origin);
    if (path)
      try {
        const info = await stat(path);
        if (info.size > 2 * 1024 * 1024) throw new Error("场景缓存过大");
        const text = await readFile(path, "utf8");
        if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new Error("场景缓存过大");
        const parsed = z
          .object({ endpointOrigin: z.literal(origin), response: responseSchema })
          .parse(JSON.parse(text));
        cached.set(origin, parsed.response as ClientScenesResponse);
      } catch {
        /* 缓存缺失或损坏不能阻塞正常客户端。 */
      }
    if (!cached.has(origin)) cached.set(origin, empty());
    return cached.get(origin)!;
  };
  const refresh = async (origin: string) => {
    const previous = await snapshot(origin);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), dependencies.requestTimeoutMs ?? 3000);
    try {
      const response = await abortableHubOperation(
        dependencies.apiClient.request(`${origin}/api/v1/client/scenes`, {
          method: "GET",
          redirect: "error",
          signal: controller.signal,
        }),
        controller.signal,
      );
      const next = responseSchema.parse(
        await readBoundedHubJson(response, controller.signal),
      ) as ClientScenesResponse;
      if ((await endpoint()) !== origin) return snapshot(await endpoint());
      const path = cachePath(origin);
      if (path)
        await atomicWritePrivateTextFile(
          path,
          JSON.stringify({ endpointOrigin: origin, response: next }),
        );
      cached.set(origin, next);
      return (await endpoint()) === origin ? structuredClone(next) : snapshot(await endpoint());
    } catch {
      return (await endpoint()) === origin ? structuredClone(previous) : snapshot(await endpoint());
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    async list() {
      let origin: string;
      try {
        origin = await endpoint();
      } catch {
        return empty();
      }
      let pending = inflight.get(origin);
      if (!pending) {
        pending = refresh(origin).finally(() => inflight.delete(origin));
        inflight.set(origin, pending);
      }
      return structuredClone(await pending);
    },
  };
}
