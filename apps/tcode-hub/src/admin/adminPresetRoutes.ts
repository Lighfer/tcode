import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import {
  parseProviderPresetInput,
  parseProviderProbeInput,
  ProviderPresetInputError,
} from "../store/providerPresetInput.js";
import { ProviderPresetConflictError, toAdminPreset } from "../store/providerPresets.js";
import { readJsonBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";
import { probeProvider } from "./providerProbe.js";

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

  /** 探测失败（连不上、鉴权失败等）本身就是探测结果，仍返回 200；只有输入不合法才报错。 */
  app.post("/admin/api/provider-presets/probe", async (c) => {
    const body = await readJsonBody(c, 16 * 1024);
    try {
      const { apiType, baseUrl, apiKey, presetId } = parseProviderProbeInput(body);
      let key = apiKey;
      if (key === null && presetId !== null) {
        const saved = hub.providerPresets.list().find((preset) => preset.id === presetId);
        if (!saved) throw new AdminHttpError(404, "模型配置不存在");
        if (saved.baseUrl !== baseUrl) {
          throw new AdminHttpError(400, "接口地址已修改，请重新输入 API Key 后再测试");
        }
        key = saved.apiKey;
      }
      return c.json(okEnvelope(await probeProvider({ apiType, baseUrl, apiKey: key })));
    } catch (error) {
      throw toHttpError(error);
    }
  });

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
