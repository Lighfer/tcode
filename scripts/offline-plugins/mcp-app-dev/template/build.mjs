import { build } from "esbuild";
import { cp, mkdir, writeFile } from "node:fs/promises";

// 服务器和页面全部打进发布目录；运行时不引用开发套件、node_modules 或公网 CDN。
await mkdir("plugin/dist", { recursive: true });
await build({
  entryPoints: ["server.ts"],
  outfile: "plugin/dist/server.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  banner: {
    js: 'import {createRequire as createLocalRequire} from "node:module";const require=createLocalRequire(import.meta.url);',
  },
});
const client = await build({
  entryPoints: ["app.ts"],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome120",
  write: false,
});
const script = client.outputFiles[0].text.replaceAll("</script", "<\\/script");
await writeFile(
  "plugin/dist/panel.html",
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>本地插件</title><style>body{margin:0;padding:16px;font-family:var(--font-sans,system-ui);font-size:var(--font-text-md-size,1rem);color:var(--color-text-primary,#222);background:var(--color-background-primary,#fff)}button{font:inherit;padding:8px 12px;border-radius:6px}pre{white-space:pre-wrap}</style><h1>本地插件示例</h1><button id="refresh" disabled>读取本地时间</button><pre id="result" role="status">正在连接宿主…</pre><script>${script}</script></html>`,
);
await mkdir("plugin/.tcode-plugin", { recursive: true });
await cp("plugin-manifest.json", "plugin/.tcode-plugin/plugin.json");
console.log("本地插件构建成功：plugin。服务器与页面均已自包含。");
