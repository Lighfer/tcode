import { cp, rm } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "../../../scripts/spawn-command.mjs";
import { assertNoExternalResources } from "./externalResources.mjs";

const HUB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(HUB_ROOT, "../..");
const WEB_DIST = join(REPO_ROOT, "packages/web/dist");
const TARGET = join(HUB_ROOT, "dist/web");

runCommand("pnpm", ["--filter", "@tcode/web", "build"], {
  cwd: REPO_ROOT,
  env: { ...process.env, TCODE_ENV: process.env.TCODE_ENV ?? "production" },
});

await rm(TARGET, { recursive: true, force: true });
await cp(WEB_DIST, TARGET, {
  recursive: true,
  // 开发输出可能位于目录链接中；镜像必须包含文件本体，不能保留开发机的路径。
  dereference: true,
  filter: (source) => extname(source).toLowerCase() !== ".map",
});

const fileCount = await assertNoExternalResources(TARGET, "落地页");
console.log(
  `落地页已构建到 ${TARGET}，共 ${fileCount} 个文件（已排除 sourcemap，未发现外部主机资源引用）`,
);
