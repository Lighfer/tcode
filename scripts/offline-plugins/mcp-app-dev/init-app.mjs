import { cp, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 开发套件自带固定 SDK 和构建工具；新项目只建立本地依赖关联，不运行 npm install。
const kit = dirname(fileURLToPath(import.meta.url));
const destination = process.argv[2] && resolve(process.argv[2]);
if (!destination) throw new Error("用法：node init-app.mjs <新项目目录>");
await mkdir(destination, { recursive: true });
if ((await readdir(destination)).length)
  throw new Error("新项目目录必须为空，避免覆盖已有源文件。");
await cp(join(kit, "template"), destination, { recursive: true });
await symlink(
  join(kit, "node_modules"),
  join(destination, "node_modules"),
  process.platform === "win32" ? "junction" : "dir",
);
await writeFile(
  join(destination, "package.json"),
  JSON.stringify(
    {
      name: "tcode-local-mcp-app",
      version: "1.0.0",
      type: "module",
      private: true,
      scripts: { build: "node build.mjs" },
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `离线插件项目已创建：${destination}。在项目目录使用 TCode 随包解释器执行 build.mjs，随后安装生成的 plugin 目录。`,
);
