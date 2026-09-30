#!/usr/bin/env node

// 内网更新服务器：把 collect-release-assets.mjs 生成的发布目录当作静态站点提供给客户端。
// 客户端只需要 GET/HEAD 和真实的 404（不存在的文件不能回退成 200 页面）。
// 不实现 Range 也不声明 Accept-Ranges：electron-updater 的差分下载会因此明确失败并退回整包下载，
// 内网带宽下整包下载足够；需要差分更新时改用支持多区间 Range 的 nginx。

import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { pipeline } from "node:stream";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const DEFAULT_PORT = 51234;

// URL 解析或解码失败（如 `%zz`）会抛错，由调用方按 400 处理；解析出的路径越出根目录时返回 null。
function toFilePath(root, requestUrl) {
  const { pathname } = new URL(requestUrl, "http://localhost");
  const filePath = resolve(root, `.${decodeURIComponent(pathname)}`);
  return filePath.startsWith(root + sep) ? filePath : null;
}

async function findFile(root, requestUrl) {
  const filePath = toFilePath(root, requestUrl);
  if (!filePath) {
    return null;
  }
  const info = await stat(filePath).catch(() => null);
  return info?.isFile() ? { filePath, size: info.size } : null;
}

export function createUpdateFeedServer(rootDir, log = () => {}) {
  const root = resolve(rootDir);
  return createServer(async (req, res) => {
    const reply = (status, headers = {}, body) => {
      log(`${req.method} ${req.url} -> ${status}`);
      res.writeHead(status, headers);
      res.end(body);
    };

    if (req.method !== "GET" && req.method !== "HEAD") {
      reply(405, { Allow: "GET, HEAD" });
      return;
    }

    let file;
    try {
      file = await findFile(root, req.url ?? "/");
    } catch {
      reply(400);
      return;
    }
    if (!file) {
      reply(404, { "Content-Type": "text/plain; charset=utf-8" }, "Not Found");
      return;
    }

    log(`${req.method} ${req.url} -> 200`);
    res.writeHead(200, {
      "Content-Type":
        extname(file.filePath) === ".yml" ? "text/yaml; charset=utf-8" : "application/octet-stream",
      "Content-Length": file.size,
      "Cache-Control": "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    pipeline(createReadStream(file.filePath), res, () => {});
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      port: { type: "string", default: String(DEFAULT_PORT) },
      host: { type: "string", default: "0.0.0.0" },
    },
  });
  if (!values.root || !existsSync(values.root)) {
    console.error(
      "用法: node serve-update-feed.mjs --root <发布目录> [--port 51234] [--host 0.0.0.0]",
    );
    process.exit(1);
  }

  const server = createUpdateFeedServer(values.root, (line) =>
    console.log(`${new Date().toISOString()} ${line}`),
  );
  server.on("error", (error) => {
    console.error(`更新服务器启动失败: ${error.message}`);
    process.exit(1);
  });
  server.listen(Number(values.port), values.host, () => {
    console.log(
      `更新服务器已启动: http://${values.host}:${values.port}/ 目录: ${resolve(values.root)}`,
    );
  });
}
