import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import { ComputerUsePublishConflictError } from "../marketplace/computerUseCompatibility.js";
import { PluginArchiveError } from "../marketplace/pluginArchive.js";
import { publishPlugin, unpublishPlugin } from "../marketplace/pluginPublisher.js";
import { stageRequestBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";

/** 插件发布与下架：压缩包校验、哈希与落盘都由 `plugin add` 共用的发布模块完成。 */
export function registerAdminPluginRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/plugins", (c) => c.json(okEnvelope({ plugins: hub.plugins.list() })));

  app.post("/admin/api/plugins", async (c) => {
    const staged = await stageRequestBody(c, hub);
    try {
      const plugin = await publishPlugin(hub, staged.path, {
        path: c.req.query("path")?.trim() || undefined,
        category: c.req.query("category")?.trim() || undefined,
      });
      return c.json(okEnvelope({ plugin }));
    } catch (error) {
      if (error instanceof PluginArchiveError) throw new AdminHttpError(400, error.message);
      // 只翻译调用方可以消除的发布冲突；登记或包文件自身的故障交给统一 500 边界，避免误导管理员反复上传。
      if (error instanceof ComputerUsePublishConflictError)
        throw new AdminHttpError(409, error.message);
      throw error;
    } finally {
      await staged.discard();
    }
  });

  app.delete("/admin/api/plugins/:name", async (c) => {
    if (!(await unpublishPlugin(hub, c.req.param("name")))) {
      throw new AdminHttpError(404, "插件未发布");
    }
    return c.json(okEnvelope({ removed: true }));
  });
}
