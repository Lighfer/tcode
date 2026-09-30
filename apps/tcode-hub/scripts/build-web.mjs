import { cp, readdir, readFile, rm } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "../../../scripts/spawn-command.mjs";

const HUB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(HUB_ROOT, "../..");
const WEB_DIST = join(REPO_ROOT, "packages/web/dist");
const TARGET = join(HUB_ROOT, "dist/web");

/** 入口页与样式表里引用外部主机的资源在内网无法加载，构建期直接拦截。 */
const EXTERNAL_RESOURCE_PATTERN =
  /(?:\b(?:src|href)\s*=\s*["']?|@import\s+(?:url\()?["']?|url\(\s*["']?)https?:\/\//iu;
const CHECKED_EXTENSIONS = new Set([".html", ".css"]);

async function* walkFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) yield* walkFiles(fullPath);
    else yield fullPath;
  }
}

async function assertNoExternalResources(directory) {
  let fileCount = 0;
  for await (const file of walkFiles(directory)) {
    fileCount += 1;
    if (!CHECKED_EXTENSIONS.has(extname(file).toLowerCase())) continue;
    if (EXTERNAL_RESOURCE_PATTERN.test(await readFile(file, "utf8"))) {
      throw new Error(`落地页产物引用了外部主机资源，内网无法加载: ${file}`);
    }
  }
  return fileCount;
}

runCommand("pnpm", ["--filter", "@tcode/web", "build"], {
  cwd: REPO_ROOT,
  env: { ...process.env, TCODE_ENV: process.env.TCODE_ENV ?? "production" },
});

await rm(TARGET, { recursive: true, force: true });
await cp(WEB_DIST, TARGET, {
  recursive: true,
  filter: (source) => extname(source).toLowerCase() !== ".map",
});

const fileCount = await assertNoExternalResources(TARGET);
console.log(
  `落地页已构建到 ${TARGET}，共 ${fileCount} 个文件（已排除 sourcemap，未发现外部主机资源引用）`,
);
