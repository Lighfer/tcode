import type { Context, Hono } from "hono";
import type { HubContext } from "../context.js";
import { okEnvelope } from "../http/envelope.js";
import {
  deleteUpdateSourceFile,
  installUpdateSourceFile,
  listUpdateSourceFiles,
} from "../updates/updateSource.js";
import {
  assertNotCatalogManaged,
  parseUpdateSourcePath,
  UpdateSourceError,
  type UpdateSourceErrorKind,
} from "../updates/updateSourcePath.js";
import { stageRequestBody } from "./adminBody.js";
import { AdminHttpError, type AdminErrorStatus } from "./adminError.js";

const STATIC_API_PREFIX = "/admin/api/static/";

const STATUS_BY_ERROR_KIND: Readonly<Record<UpdateSourceErrorKind, AdminErrorStatus>> = {
  "invalid-path": 400,
  reserved: 409,
  "not-found": 404,
  "invalid-metadata": 422,
};

/** 更新源的预期失败转成对应状态码的管理接口错误，其余错误原样抛出。 */
function translateUpdateSourceError(error: unknown): unknown {
  return error instanceof UpdateSourceError
    ? new AdminHttpError(STATUS_BY_ERROR_KIND[error.kind], error.message)
    : error;
}

/**
 * 路径取自未解码的请求路径并按段解码：编码后的分隔符与 `..` 因此无法绕过校验。
 * 该函数在读取请求体之前调用，非法路径不会触发任何磁盘写入。
 */
function requestSegments(c: Context): string[] {
  try {
    const segments = parseUpdateSourcePath(
      new URL(c.req.url).pathname.slice(STATIC_API_PREFIX.length),
    );
    assertNotCatalogManaged(segments);
    return segments;
  } catch (error) {
    throw translateUpdateSourceError(error);
  }
}

/** 更新源（static/）文件的列表、上传与删除。 */
export function registerAdminStaticRoutes(app: Hono, hub: HubContext): void {
  app.get("/admin/api/static", async (c) =>
    c.json(okEnvelope(await listUpdateSourceFiles(hub.paths.staticDir))),
  );

  app.put(`${STATIC_API_PREFIX}*`, async (c) => {
    const segments = requestSegments(c);
    const staged = await stageRequestBody(c, hub);
    try {
      await installUpdateSourceFile(hub.paths.staticDir, staged.path, segments);
    } catch (error) {
      await staged.discard();
      throw translateUpdateSourceError(error);
    }
    return c.json(
      okEnvelope({ path: segments.join("/"), size: staged.size, sha512: staged.sha512 }),
    );
  });

  app.delete(`${STATIC_API_PREFIX}*`, async (c) => {
    try {
      await deleteUpdateSourceFile(hub.paths.staticDir, requestSegments(c));
    } catch (error) {
      throw translateUpdateSourceError(error);
    }
    return c.json(okEnvelope({ removed: true }));
  });
}
