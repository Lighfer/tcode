import type { Hono } from "hono";
import {
  CatalogError,
  describePublishedRelease,
  publishBuiltinRelease,
  removePublishedRelease,
} from "../catalog/builtinRelease.js";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import { collectHubOverview } from "../overview.js";
import { discardShare, purgeExpiredShares } from "../share/shareLifecycle.js";
import { ClientConfigError, DEFAULT_CLIENT_CONFIGS } from "../store/clientConfigs.js";
import { parseSceneConfigs } from "../store/scenes.js";
import { AdminHttpError } from "./adminError.js";
import { readJsonBody, readTextBody } from "./adminBody.js";

const OWNER_PREFIX_LENGTH = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 概览、客户端配置、场景模板、模型目录与分享：均为对现有存储的薄封装，业务规则由存储层与发布模块承担。 */
export function registerAdminContentRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/overview", async (c) => c.json(okEnvelope(await collectHubOverview(hub))));

  app.get("/admin/api/config", (c) =>
    c.json(
      okEnvelope({ defaults: DEFAULT_CLIENT_CONFIGS, overrides: hub.clientConfigs.overrides() }),
    ),
  );
  app.put("/admin/api/config/:key", async (c) => {
    const body = await readJsonBody(c);
    if (!isRecord(body) || !("value" in body)) {
      throw new AdminHttpError(400, "请求体必须是含 value 字段的 JSON 对象");
    }
    try {
      hub.clientConfigs.set(c.req.param("key"), body.value);
    } catch (error) {
      if (error instanceof ClientConfigError) throw new AdminHttpError(400, error.message);
      throw error;
    }
    return c.json(okEnvelope({ overrides: hub.clientConfigs.overrides() }));
  });
  app.delete("/admin/api/config/:key", (c) => {
    hub.clientConfigs.unset(c.req.param("key"));
    return c.json(okEnvelope({ overrides: hub.clientConfigs.overrides() }));
  });

  app.get("/admin/api/scenes", (c) => c.json(okEnvelope({ scenes: hub.scenes.list() })));
  app.put("/admin/api/scenes", async (c) => {
    let scenes: ReturnType<typeof parseSceneConfigs>;
    try {
      scenes = parseSceneConfigs(await readJsonBody(c));
    } catch (error) {
      if (error instanceof AdminHttpError) throw error;
      throw new AdminHttpError(400, error instanceof Error ? error.message : String(error));
    }
    hub.scenes.replaceAll(scenes);
    return c.json(okEnvelope({ count: scenes.length }));
  });

  app.get("/admin/api/catalog", async (c) =>
    c.json(okEnvelope(await describePublishedRelease(hub.paths))),
  );
  app.put("/admin/api/catalog", async (c) => {
    const text = await readTextBody(c);
    try {
      return c.json(okEnvelope(await publishBuiltinRelease(hub.paths, text)));
    } catch (error) {
      if (error instanceof CatalogError) {
        throw new AdminHttpError(error.kind === "conflict" ? 409 : 400, error.message);
      }
      throw error;
    }
  });
  app.delete("/admin/api/catalog", async (c) => {
    if (!(await removePublishedRelease(hub.paths))) {
      throw new AdminHttpError(404, "当前未发布内置模型目录");
    }
    return c.json(okEnvelope({ removed: true }));
  });

  app.get("/admin/api/shares", (c) =>
    c.json(
      okEnvelope({
        shares: hub.shares.listConfirmed().map((share) => ({
          code: share.code,
          title: share.title,
          accessMode: share.accessMode,
          uploadedArtifacts: share.uploadedArtifacts,
          createdAt: share.createdAt,
          expiresAt: share.expiresAt,
          ownerPrefix: share.ownerId.slice(0, OWNER_PREFIX_LENGTH),
        })),
      }),
    ),
  );
  app.post("/admin/api/shares/gc", async (c) =>
    c.json(okEnvelope({ purged: await purgeExpiredShares(hub.shares, hub.shareFiles) })),
  );
  app.delete("/admin/api/shares/:code", async (c) => {
    const share = hub.shares.findByCode(c.req.param("code"));
    if (!share) throw new AdminHttpError(404, "分享不存在");
    await discardShare(hub.shares, hub.shareFiles, share.id);
    return c.json(okEnvelope({ removed: true }));
  });
}
