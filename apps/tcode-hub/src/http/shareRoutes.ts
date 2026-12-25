import { isIP } from "node:net";
import type { HttpBindings } from "@hono/node-server";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { HubContext } from "../context.js";
import { logError } from "../logger.js";
import { ArtifactUrlSigner } from "../share/artifactUrlSigner.js";
import type { ShareDeps } from "../share/shareDeps.js";
import { shareErrors } from "../share/shareErrors.js";
import { resolveOwnerId } from "../share/shareIdentity.js";
import { ShareManager } from "../share/shareManager.js";
import { SharePublisher } from "../share/sharePublisher.js";
import { resolveShareRequestId } from "../share/shareRequestId.js";
import { ShareViewer } from "../share/shareViewer.js";
import type { ArtifactDescriptor } from "../share/shareWire.js";
import { okEnvelope, errorEnvelope } from "./envelope.js";
import { resolvePublicOrigin } from "./publicUrl.js";
import { createFileResponse, lookupFileInRoot } from "./staticFiles.js";

const SHARES_PREFIX = "/api/v1/shares";
const SMALL_BODY_BYTES = 64 * 1024;
/** 在载荷上限之外为信封字段与 multipart 边界预留的余量。 */
const BODY_ENVELOPE_SLACK_BYTES = 1024 * 1024;

/** 附件由同源下发：nosniff 禁止类型嗅探，sandbox 阻止直接打开 HTML 附件时执行脚本。 */
const ARTIFACT_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox",
} as const;

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw shareErrors.invalidRequest("请求体不是合法 JSON");
  }
}

/**
 * 发布者的连接 IP：只取 Node HTTP 连接的对端地址，IPv4 映射的 IPv6 归一为 IPv4。
 * 不读取 X-Forwarded-For 等转发头，客户端不能指定这个值；取不到或不是合法 IP 时返回 null。
 */
function publisherIpOf(c: Context): string | null {
  const address = (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket.remoteAddress;
  const ip = address?.replace(/^::ffff:/u, "");
  return ip && isIP(ip) ? ip : null;
}

function contentDisposition(displayName: string): string {
  return `inline; filename*=UTF-8''${encodeURIComponent(displayName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * 会话分享接口。发布侧接口必须带设备令牌；预览与导入令牌可选，
 * 有令牌时按所有者放行私有分享。附件下载不看令牌，只认签名。
 */
export function registerShareRoutes(app: Hono, hub: HubContext): void {
  const deps: ShareDeps = {
    limits: hub.config.share,
    db: hub.db,
    store: hub.shares,
    files: hub.shareFiles,
    signer: ArtifactUrlSigner.fromSettings(hub.settings),
    now: () => Date.now(),
  };
  const publisher = new SharePublisher(deps);
  const manager = new ShareManager(deps);
  const viewer = new ShareViewer(deps);
  const originOf = (c: Context): string => resolvePublicOrigin(c, hub.config.publicUrl);
  const requireOwner = (c: Context): string => {
    const ownerId = resolveOwnerId(c.req.header("authorization"));
    if (!ownerId) throw shareErrors.publishAuthRequired();
    return ownerId;
  };
  const optionalOwner = (c: Context): string | null =>
    resolveOwnerId(c.req.header("authorization"));
  const limitBody = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: (c) => {
        const requestId = resolveShareRequestId(c);
        c.header("x-request-id", requestId);
        return c.json(errorEnvelope(3209, "请求体超过上限", { logid: requestId }), 413);
      },
    });

  app.use(`${SHARES_PREFIX}/*`, async (c, next) => {
    const requestId = resolveShareRequestId(c);
    c.header("x-request-id", requestId);
    await next();
    c.header("x-request-id", requestId);
  });

  app.get(`${SHARES_PREFIX}/capabilities`, (c) => {
    requireOwner(c);
    return c.json(okEnvelope(publisher.capabilities()));
  });

  app.post(`${SHARES_PREFIX}/preparations`, limitBody(SMALL_BODY_BYTES), async (c) =>
    c.json(
      okEnvelope(
        await publisher.createPreparation(
          requireOwner(c),
          await readJsonBody(c),
          originOf(c),
          publisherIpOf(c),
        ),
      ),
    ),
  );

  app.post(
    `${SHARES_PREFIX}/preparations/:id/artifacts`,
    limitBody(deps.limits.maxArtifactBytes + BODY_ENVELOPE_SLACK_BYTES),
    async (c) => {
      const ownerId = requireOwner(c);
      const form = await c.req.parseBody().catch(() => {
        throw shareErrors.invalidRequest("请求体不是合法的 multipart 表单");
      });
      const data = await publisher.uploadArtifact(ownerId, c.req.param("id"), {
        descriptor: form.descriptor,
        file: form.file,
      });
      return c.json(okEnvelope(data));
    },
  );

  app.post(
    `${SHARES_PREFIX}/preparations/:id/confirm`,
    limitBody(deps.limits.maxPayloadBytes + BODY_ENVELOPE_SLACK_BYTES),
    async (c) =>
      c.json(
        okEnvelope(
          publisher.confirm(requireOwner(c), c.req.param("id"), await readJsonBody(c), originOf(c)),
        ),
      ),
  );

  // 设备自助分享管理路由需注册在 `/:code/*` 参数路由之前，避免路径歧义。
  app.get(`${SHARES_PREFIX}/mine`, (c) =>
    c.json(
      okEnvelope(
        manager.listMine(
          requireOwner(c),
          { limit: c.req.query("limit"), cursor: c.req.query("cursor") },
          originOf(c),
        ),
      ),
    ),
  );

  app.patch(`${SHARES_PREFIX}/mine/:shareId`, limitBody(SMALL_BODY_BYTES), async (c) =>
    c.json(
      okEnvelope(
        manager.updateMine(
          requireOwner(c),
          c.req.param("shareId"),
          await readJsonBody(c),
          originOf(c),
        ),
      ),
    ),
  );

  app.post(`${SHARES_PREFIX}/mine/:shareId/revoke`, (c) =>
    c.json(okEnvelope(manager.revokeMine(requireOwner(c), c.req.param("shareId"), originOf(c)))),
  );

  app.post(`${SHARES_PREFIX}/mine/:shareId/restore`, (c) =>
    c.json(okEnvelope(manager.restoreMine(requireOwner(c), c.req.param("shareId"), originOf(c)))),
  );

  app.delete(`${SHARES_PREFIX}/mine/:shareId`, async (c) =>
    c.json(okEnvelope(await manager.deleteMine(requireOwner(c), c.req.param("shareId")))),
  );

  app.get(`${SHARES_PREFIX}/:code/preview`, (c) =>
    c.json(okEnvelope(viewer.preview(c.req.param("code"), optionalOwner(c), originOf(c)))),
  );

  app.post(`${SHARES_PREFIX}/:code/continuation`, limitBody(SMALL_BODY_BYTES), async (c) =>
    c.json(
      okEnvelope(
        viewer.continuation(
          c.req.param("code"),
          optionalOwner(c),
          await readJsonBody(c),
          originOf(c),
        ),
      ),
    ),
  );

  app.on(["GET", "HEAD"], `${SHARES_PREFIX}/:code/artifacts/:artifactId`, async (c) => {
    const { artifact, relativePath } = viewer.resolveArtifact(
      c.req.param("code"),
      c.req.param("artifactId"),
      Number(c.req.query("exp")),
      c.req.query("sig") ?? "",
    );
    const lookup = await lookupFileInRoot(hub.paths.sharesDir, relativePath);
    if (lookup.kind !== "file") {
      logError(`分享附件 ${artifact.artifactId} 已登记但文件缺失或无法访问`);
      throw shareErrors.notFound();
    }
    const descriptor = JSON.parse(artifact.descriptorJson) as ArtifactDescriptor;
    return createFileResponse(lookup, {
      method: c.req.method,
      cacheControl: "no-store",
      contentType: descriptor.mime_type,
      headers: {
        ...ARTIFACT_SECURITY_HEADERS,
        "Content-Disposition": contentDisposition(descriptor.display_name),
      },
    });
  });
}
