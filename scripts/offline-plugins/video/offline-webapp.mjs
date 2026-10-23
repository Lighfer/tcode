import { spawn } from "node:child_process";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtime = process.env.V2C_RUNTIME_ROOT;
if (!runtime) throw new Error("请通过插件离线启动器运行网页命令。");
const [mode, name = "复刻网页", template = "default"] = process.argv.slice(2);
const project = resolve(
  process.env.PROJECT_PATH || (mode === "init-webapp" ? join(process.cwd(), "app") : name),
);

/** 只为包内模板建立依赖链接；已有依赖目录不删除、不覆盖，不调用包管理器安装。 */
async function linkDependencies() {
  const target = join(project, "node_modules");
  const source = join(runtime, "web-dependencies/node_modules");
  const existing = await lstat(target).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing) {
    if (!existing.isSymbolicLink())
      throw new Error("项目已有独立 node_modules，请保留并核对依赖，不自动覆盖。");
    if ((await realpath(target)).toLowerCase() !== (await realpath(source)).toLowerCase())
      throw new Error("项目依赖链接属于其它运行环境，请保留原链接并使用新的项目目录。");
    return;
  }
  await symlink(source, target, "junction");
}

if (mode === "init-webapp") {
  if (!["default", "default-3d"].includes(template))
    throw new Error("离线包仅包含 default 与 default-3d 模板。");
  await mkdir(project, { recursive: true });
  if ((await readdir(project)).length)
    throw new Error("目标网页目录不是空目录，请指定新的 PROJECT_PATH，避免覆盖已有文件。");
  await cp(join(plugin, "skills/web-replicate/templates", template, "template"), project, {
    recursive: true,
  });
  const html = await readFile(join(project, "index.html"), "utf8");
  const title = name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  await writeFile(
    join(project, "index.html"),
    html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`),
  );
  await linkDependencies();
  console.log(`离线网页已创建：${project}。依赖来自插件完整包，没有执行 npm install 或 Git 操作。`);
} else if (mode === "relink") {
  await linkDependencies();
  console.log(`离线依赖已关联：${project}`);
} else if (mode === "build") {
  // 随包 Node 与 npm 的路径来自同一个运行时所有者，终端不需要系统安装。
  const child = spawn(
    process.execPath,
    [join(runtime, "node/node_modules/npm/bin/npm-cli.js"), "run", "build"],
    {
      cwd: project,
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        npm_config_offline: "true",
        npm_config_audit: "false",
        npm_config_fund: "false",
        npm_config_update_notifier: "false",
      },
    },
  );
  child.once("error", (error) => {
    console.error(`离线构建启动失败：${error.message}`);
    process.exitCode = 1;
  });
  child.once("exit", (code) => {
    process.exitCode = code ?? 1;
  });
} else throw new Error(`未知网页命令：${mode}`);
