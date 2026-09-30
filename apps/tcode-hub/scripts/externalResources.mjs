import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

/** 入口页与样式表里引用外部主机的资源在内网无法加载，构建期直接拦截。 */
const EXTERNAL_RESOURCE_PATTERN =
  /(?:\b(?:src|href)\s*=\s*["']?|@import\s+(?:url\()?["']?|url\(\s*["']?)https?:\/\//iu;
const CHECKED_EXTENSIONS = new Set([".html", ".css"]);

export async function* walkFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) yield* walkFiles(fullPath);
    else yield fullPath;
  }
}

/** 扫描目录下所有 html 与 css，发现引用外部主机的资源就抛错；返回扫描到的文件总数。 */
export async function assertNoExternalResources(directory, label) {
  let fileCount = 0;
  for await (const file of walkFiles(directory)) {
    fileCount += 1;
    if (!CHECKED_EXTENSIONS.has(extname(file).toLowerCase())) continue;
    if (EXTERNAL_RESOURCE_PATTERN.test(await readFile(file, "utf8"))) {
      throw new Error(`${label}产物引用了外部主机资源，内网无法加载: ${file}`);
    }
  }
  return fileCount;
}
