import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import {
  parseProviderPresetInput,
  ProviderPresetInputError,
} from "../store/providerPresetInput.js";
import { ProviderPresetConflictError, toAdminPreset } from "../store/providerPresets.js";
import { readJsonBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";

/** 校验与存储规则分别归 `parseProviderPresetInput` 与 `ProviderPresetStore`，这里只把预期失败映射成 HTTP 状态。 */
function toHttpError(error: unknown): unknown {
  if (error instanceof ProviderPresetInputError) return new AdminHttpError(400, error.message);
  if (error instanceof ProviderPresetConflictError) return new AdminHttpError(409, error.message);
  return error;
}

export function registerAdminPresetRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/provider-presets", (c) =>
    c.json(okEnvelope({ presets: hub.providerPresets.list().map(toAdminPreset) })),
  );

  app.post("/admin/api/provider-presets", async (c) => {
    const body = await readJsonBody(c);
    try {
      const preset = hub.providerPresets.create(parseProviderPresetInput(body));
      return c.json(okEnvelope({ preset: toAdminPreset(preset) }));
    } catch (error) {
      throw toHttpError(error);
    }
  });

  app.put("/admin/api/provider-presets/:id", async (c) => {
    const body = await readJsonBody(c);
    try {
      const preset = hub.providerPresets.update(c.req.param("id"), parseProviderPresetInput(body));
      if (!preset) throw new AdminHttpError(404, "模型配置不存在");
      return c.json(okEnvelope({ preset: toAdminPreset(preset) }));
    } catch (error) {
      throw toHttpError(error);
    }
  });

  app.delete("/admin/api/provider-presets/:id", (c) => {
    try {
      if (!hub.providerPresets.remove(c.req.param("id"))) {
        throw new AdminHttpError(404, "模型配置不存在");
      }
      return c.json(okEnvelope({ removed: true }));
    } catch (error) {
      throw toHttpError(error);
    }
  });
}
