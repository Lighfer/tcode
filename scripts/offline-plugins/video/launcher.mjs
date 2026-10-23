import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 保留已安装 Node 的调用方兼容入口；MCP 与 Hook 直接调用随包 Python，此入口也只转交同一启动器。
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let dataRoot = process.env.TCODE_PLUGIN_DATA || process.env.CLAUDE_PLUGIN_DATA;
if (args[0] === "--data-root") {
  args.shift();
  dataRoot = args.shift();
}
const mode = args.shift() || "env-check";
if (process.platform !== "win32" || process.arch !== "x64")
  throw new Error("本视频插件离线版仅支持 Windows x64，请使用对应平台的分发包。");

// Shell 工具不继承某个插件的私有环境；会话 Hook 留下的是宿主数据路径的派生指针。
if (!dataRoot) {
  const pointer = JSON.parse(
    await readFile(join(process.cwd(), ".v2c/tcode-runtime.json"), "utf8").catch(() => "null"),
  );
  if (pointer?.pluginRoot === root) dataRoot = pointer.dataRoot;
}
if (!dataRoot)
  throw new Error("未提供插件数据目录，请在已启用插件的会话中运行，或指定 --data-root。");
dataRoot = resolve(dataRoot);
const manifest = JSON.parse(await readFile(join(root, "runtime-manifest.json"), "utf8"));
// 先校验启动所必需的 Python 文件，不能让损坏的解释器继续解包或启动 MCP。
for (const entry of manifest.seed) {
  const bytes = await readFile(join(root, entry.file));
  if (
    bytes.length !== entry.bytes ||
    createHash("sha256").update(bytes).digest("hex") !== entry.sha256
  )
    throw new Error(`离线 Python 启动文件校验失败：${entry.file}`);
}
const child = spawn(
  join(root, "runtime/python/python.exe"),
  [join(root, "scripts/bootstrap.py"), root, dataRoot, mode, ...args],
  {
    cwd: process.cwd(),
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8",
      PYTHONDONTWRITEBYTECODE: "1",
      TCODE_PLUGIN_ROOT: root,
      TCODE_PLUGIN_DATA: dataRoot,
    },
  },
);
child.once("error", (error) => {
  console.error(`离线运行环境启动失败：${error.message}`);
  process.exitCode = 1;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
