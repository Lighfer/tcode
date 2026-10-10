import { readFile } from "node:fs/promises";
import type { Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import { readJsonBody, stageRequestBody } from "./adminBody.js";
import { AdminHttpError } from "./adminError.js";
export function registerAdminSkillRoutes(app: Hono, hub: HubContext) {
  app.get("/admin/api/skills", (c) =>
    c.json(
      okEnvelope({
        skills: hub.skills.list(),
        drafts: hub.skills.drafts(),
        sources: hub.skills.sources,
        jobs: [...hub.skills.jobs.values()],
      }),
    ),
  );
  app.post("/admin/api/skills/prepare/:id", async (c) => {
    try {
      return c.json(okEnvelope(await hub.skills.prepare(c.req.param("id"))), 202);
    } catch (error) {
      throw new AdminHttpError(400, error instanceof Error ? error.message : "准备失败");
    }
  });
  app.post("/admin/api/skills/upload", async (c) => {
    const staged = await stageRequestBody(c, hub);
    try {
      return c.json(okEnvelope(await hub.skills.stage(await readFile(staged.path))));
    } catch (error) {
      // 解压和 JSON 校验的底层错误为英文，管理页使用明确的中文纠正提示。
      const formatError = error as { code?: string; name?: string };
      const invalidFormat =
        ["Z_DATA_ERROR", "Z_BUF_ERROR", "ERR_BUFFER_TOO_LARGE"].includes(formatError?.code ?? "") ||
        ["SyntaxError", "ZodError"].includes(formatError?.name ?? "");
      throw new AdminHttpError(
        400,
        invalidFormat
          ? "离线包损坏或格式不正确，请重新生成包含完整依赖的技能包。"
          : error instanceof Error
            ? error.message
            : "离线包无效",
      );
    } finally {
      await staged.discard();
    }
  });
  app.post("/admin/api/skills/:id/publish", async (c) => {
    const body = (await readJsonBody(c)) as { sha256?: string; verified?: boolean };
    try {
      return c.json(
        okEnvelope(
          hub.skills.publish(c.req.param("id"), body?.sha256 ?? "", body?.verified === true),
        ),
      );
    } catch (error) {
      throw new AdminHttpError(400, error instanceof Error ? error.message : "发布失败");
    }
  });
  app.get("/admin/api/skills/:id/draft/:sha", async (c) => {
    try {
      return new Response(await hub.skills.bytes(c.req.param("id"), c.req.param("sha"), true), {
        headers: { "Content-Type": "application/octet-stream" },
      });
    } catch {
      throw new AdminHttpError(404, "待发布技能包不存在");
    }
  });
  app.delete("/admin/api/skills/:id", (c) => {
    hub.skills.remove(c.req.param("id"));
    return c.json(okEnvelope({ removed: true }));
  });
}
