import type { Hono } from "hono";
import { stat } from "node:fs/promises";
import type { HubContext } from "../context.js";
import { logError } from "../logger.js";
import {
  buildMarketplaceManifest,
  MARKETPLACE_ARCHIVE_URL_PREFIX,
  MARKETPLACE_MANIFEST_URL_PATH,
} from "../marketplace/marketplaceManifest.js";
import { PLUGIN_NAME_PATTERN } from "../marketplace/pluginArchive.js";
import { createFileResponse, lookupFileInRoot } from "./staticFiles.js";
import { resolvePublicOrigin } from "./publicUrl.js";
import {
  COMPUTER_USE_CAPABILITY_HEADER,
  latestModernComputerUse,
  selectComputerUseVersion,
} from "../marketplace/computerUseCompatibility.js";
import {
  OFFICIAL_ARCHIVE_PREFIX,
  OFFICIAL_ASSET_PREFIX,
} from "../marketplace/officialMirrorCatalog.js";

const ARCHIVE_FILE_PATTERN = /^([a-f0-9]{64})\.zip$/;
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** 插件市场：清单每次请求即时生成，包文件只提供数据库里登记的当前版本。 */
export function registerMarketplaceRoutes(app: Hono, hub: HubContext): void {
  app.get(MARKETPLACE_MANIFEST_URL_PATH, (c) => {
    const origin = resolvePublicOrigin(c, hub.config.publicUrl);
    const published = hub.plugins.list();
    const computerUse = selectComputerUseVersion(
      c.req.header(COMPUTER_USE_CAPABILITY_HEADER),
      hub.plugins.getComputerUseVersion("0.6.5") ?? hub.plugins.get("computer-use"),
      latestModernComputerUse((version) => hub.plugins.getComputerUseVersion(version)),
    );
    const local = published.filter((plugin) => plugin.name !== "computer-use");
    if (computerUse) local.push(computerUse);
    const manifest = buildMarketplaceManifest(local, origin);
    manifest.plugins = [
      ...(manifest.plugins as unknown[]),
      ...hub.mirror
        .entries(origin)
        .filter(
          (plugin) =>
            plugin.name !== "computer-use" && !local.some((item) => item.name === plugin.name),
        ),
    ];
    return c.json(manifest, 200, {
      "Cache-Control": "no-cache",
      Vary: COMPUTER_USE_CAPABILITY_HEADER,
    });
  });

  app.on(["GET", "HEAD"], `${OFFICIAL_ARCHIVE_PREFIX}/:name/:file`, async (c) => {
    const name = c.req.param("name");
    const sha256 = ARCHIVE_FILE_PATTERN.exec(c.req.param("file"))?.[1];
    if (!PLUGIN_NAME_PATTERN.test(name) || !sha256) return c.text("Bad Request", 400);
    try {
      const filePath = await hub.mirror.archive(name, sha256);
      if (!filePath) return c.text("Not Found", 404);
      return createFileResponse(
        { kind: "file", filePath, size: (await stat(filePath)).size },
        {
          method: c.req.method,
          cacheControl: IMMUTABLE_CACHE_CONTROL,
        },
      );
    } catch {
      return c.text("插件包暂不可用，请稍后重试", 503);
    }
  });
  app.on(["GET", "HEAD"], `${OFFICIAL_ASSET_PREFIX}/:id`, async (c) => {
    try {
      const asset = await hub.mirror.asset(c.req.param("id"));
      if (!asset) return c.text("Not Found", 404);
      return createFileResponse(
        { kind: "file", filePath: asset.path, size: (await stat(asset.path)).size },
        {
          method: c.req.method,
          cacheControl: "public, max-age=3600",
          contentType: asset.contentType,
          headers: { "X-Content-Type-Options": "nosniff" },
        },
      );
    } catch {
      return c.text("Not Found", 404);
    }
  });

  app.on(["GET", "HEAD"], `${MARKETPLACE_ARCHIVE_URL_PREFIX}/:name/:file`, async (c) => {
    const name = c.req.param("name");
    const sha256 = ARCHIVE_FILE_PATTERN.exec(c.req.param("file"))?.[1];
    if (!PLUGIN_NAME_PATTERN.test(name) || !sha256) return c.text("Bad Request", 400);

    const record = hub.plugins.getArchive(name, sha256);
    if (record?.sha256 !== sha256) return c.text("Not Found", 404);

    const lookup = await lookupFileInRoot(hub.paths.pluginsDir, `/${name}/${sha256}.zip`);
    if (lookup.kind !== "file") {
      logError(`插件 ${name} 已登记但包文件缺失或无法访问，请重新发布该插件`);
      return c.text("Not Found", 404);
    }
    return createFileResponse(lookup, {
      method: c.req.method,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });
  });
}
