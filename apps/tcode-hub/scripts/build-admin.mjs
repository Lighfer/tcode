import { readFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "../../../scripts/spawn-command.mjs";
import { assertNoExternalResources, walkFiles } from "./externalResources.mjs";

const HUB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = join(HUB_ROOT, "dist/admin");

/**
 * 管理页由 Hub 以 `default-src 'self'` 的内容安全策略提供：
 * 入口页里的内联脚本、内联样式与事件属性都会被浏览器拦截，构建期先行发现。
 */
const INLINE_CODE_PATTERNS = [
  { pattern: /<script(?![^>]*\bsrc\s*=)[^>]*>/iu, description: "内联脚本" },
  { pattern: /<style[\s>]/iu, description: "内联样式表" },
  { pattern: /\sstyle\s*=/iu, description: "style 属性" },
  { pattern: /\son[a-z]+\s*=/iu, description: "事件属性" },
];

/**
 * 脚本产物里允许出现的 http(s) 地址前缀：
 * - XML 命名空间常量，只用于创建 SVG/MathML 元素，不会发起请求；
 * - React 生产包的错误说明链接，只出现在错误文案中。
 * 其余地址（字体 CDN、统计脚本等）一律视为外联，构建失败。
 */
const ALLOWED_SCRIPT_URL_PREFIXES = ["http://www.w3.org/", "https://react.dev/errors/"];
const SCRIPT_URL_PATTERN = /https?:\/\/[^\s"'`)\\]+/giu;

async function assertScriptUrlsKnown(directory) {
  for await (const file of walkFiles(directory)) {
    if (extname(file).toLowerCase() !== ".js") continue;
    const urls = (await readFile(file, "utf8")).match(SCRIPT_URL_PATTERN) ?? [];
    const unknown = [...new Set(urls)].filter(
      (url) => !ALLOWED_SCRIPT_URL_PREFIXES.some((prefix) => url.startsWith(prefix)),
    );
    if (unknown.length > 0) {
      throw new Error(`管理页脚本含有未登记的外部地址: ${unknown.join("、")}（${file}）`);
    }
  }
}

async function assertNoInlineCode(directory) {
  for await (const file of walkFiles(directory)) {
    if (extname(file).toLowerCase() !== ".html") continue;
    const content = await readFile(file, "utf8");
    for (const { pattern, description } of INLINE_CODE_PATTERNS) {
      if (pattern.test(content)) {
        throw new Error(`管理页入口含有${description}，会被内容安全策略拦截: ${file}`);
      }
    }
  }
}

runCommand("pnpm", ["exec", "vite", "build", "--config", "admin-web/vite.config.ts"], {
  cwd: HUB_ROOT,
  env: { ...process.env, NODE_ENV: "production" },
});

await assertNoInlineCode(TARGET);
await assertScriptUrlsKnown(TARGET);
const fileCount = await assertNoExternalResources(TARGET, "管理页");
console.log(
  `管理页已构建到 ${TARGET}，共 ${fileCount} 个文件（未发现外部主机资源引用、未登记的脚本内地址与内联脚本、样式）`,
);
