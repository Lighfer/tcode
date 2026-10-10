import type { Hono } from "hono";
import { z } from "zod";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import { parseSceneConfigs, SceneConflictError, SceneValidationError } from "../store/scenes.js";
import { readJsonBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";

const identity = z
  .object({ namespace: z.string().min(1).max(128), scene: z.string().min(1).max(128) })
  .strict();
export function registerAdminSceneRoutes(app: Hono, hub: HubContext): void {
  app.post("/admin/api/scenes/item", async (c) => {
    const parsed = z
      .object({
        scene: z.unknown(),
        previous: identity.nullable(),
        expectedUpdatedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
      })
      .strict()
      .safeParse(await readJsonBody(c));
    if (!parsed.success)
      throw new AdminHttpError(400, "单条场景保存需要 scene、previous 与 expectedUpdatedAt");
    try {
      const [scene] = parseSceneConfigs([parsed.data.scene]);
      if (!scene || !identity.safeParse({ namespace: scene.namespace, scene: scene.scene }).success)
        throw new SceneValidationError("场景命名空间和名称不能为空且最多 128 字符");
      return c.json(okEnvelope({ scene: hub.scenes.saveItem({ ...parsed.data, scene }) }));
    } catch (error) {
      // 只翻译已知草稿错误，存储故障交给统一 500 边界，避免误导管理员反复修改合法内容。
      if (error instanceof SceneConflictError) throw new AdminHttpError(409, error.message);
      if (error instanceof SceneValidationError) throw new AdminHttpError(400, error.message);
      throw error;
    }
  });
  app.delete("/admin/api/scenes/:namespace/:scene", async (c) => {
    const parsed = z
      .object({ expectedUpdatedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) })
      .strict()
      .safeParse(await readJsonBody(c, 1024));
    if (!parsed.success) throw new AdminHttpError(400, "删除场景需要已读取的 expectedUpdatedAt");
    try {
      if (
        !hub.scenes.removeItem(
          c.req.param("namespace"),
          c.req.param("scene"),
          parsed.data.expectedUpdatedAt,
        )
      )
        throw new AdminHttpError(404, "场景不存在");
      return c.json(okEnvelope({ removed: true }));
    } catch (error) {
      if (error instanceof SceneConflictError) throw new AdminHttpError(409, error.message);
      throw error;
    }
  });
}
