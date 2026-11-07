import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { copyFile, cp, mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveOfflinePluginArchives } from "../source-assets.mjs";
import { directoryFiles, extractFixedArchive, zipDirectory } from "./archive.mjs";
import { adaptVideoHooks } from "./package-video-hooks.mjs";

const sourceRoot = dirname(fileURLToPath(import.meta.url));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const CHUNK_BYTES = 45 * 1024 * 1024;
// 发布版本沿用 Hub 离线插件的约定：修改运行行为时上游补丁号加一并加 `-tcode.1`。
// 既有客户端的更新比较器会忽略预发布段，仅提升 `-tcode.N` 的修订号不会让已安装用户看到更新。
const VERSION = "0.6.3-tcode.1";

/** 先读取唯一固定资源入口，所有后续解包路径均来自已核对长度和摘要的清单。 */
export async function packageOfflineVideoPlugin({
  output = ".agent-runtime/approval-plugins/build/latest",
} = {}) {
  const out = resolve(output);
  const entries = new Map(
    (await resolveOfflinePluginArchives()).map((entry) => [entry.name, entry]),
  );
  const required = (name) => {
    const value = entries.get(name);
    if (!value) throw new Error(`缺少视频插件固定输入：${name}`);
    return value;
  };
  const original = required("video2code");
  const root = await extractFixedArchive(original.path, join(out, "work/video2code"), {
    prefix: "video2code",
  });
  // 不同输入版本不复用展开目录，防止旧 wheel 已删除的模块或 dist-info 混入新版本。
  const runtimeInputKey = sha256(
    JSON.stringify(
      ["video2code-python-wheels", "node-runtime", "ffmpeg", "video2code-web-deps"].map(
        (name) => required(name).sha256,
      ),
    ),
  ).slice(0, 16);
  const content = join(out, `work/video-runtime-${runtimeInputKey}`);
  await mkdir(content, { recursive: true });
  await extractFixedArchive(required("python").path, join(root, "runtime/python"));

  // wheel 本身是带元数据和许可证的 ZIP；本地展开不运行 pip 或任何安装脚本。
  const wheels = await extractFixedArchive(
    required("video2code-python-wheels").path,
    join(out, "work/video-wheels"),
  );
  const wheelManifest = JSON.parse(await readFile(join(wheels, "manifest.json"), "utf8"));
  if (!wheelManifest.wheels.some((w) => w.name === "mcp" && w.version === "1.9.0"))
    throw new Error("离线依赖未包含原版要求的 MCP 1.9.0");
  for (const wheel of wheelManifest.wheels) {
    const bytes = await readFile(join(wheels, wheel.file));
    if (sha256(bytes) !== wheel.sha256 || bytes.length !== wheel.bytes)
      throw new Error(`wheel 校验失败：${wheel.file}`);
    await extractFixedArchive(join(wheels, wheel.file), join(content, "python-site"));
  }
  const nodeParent = await extractFixedArchive(
    required("node-runtime").path,
    join(out, "work/video-node"),
  );
  const nodeDirectory = (await readdir(nodeParent)).find((name) => name.startsWith("node-v"));
  if (!nodeDirectory) throw new Error("Node 固定归档结构无效");
  await cp(join(nodeParent, nodeDirectory), join(content, "node"), { recursive: true });
  const ffParent = await extractFixedArchive(
    required("ffmpeg").path,
    join(out, "work/video-ffmpeg"),
  );
  const ffDirectory = (await readdir(ffParent)).find((name) => name.startsWith("ffmpeg-"));
  if (!ffDirectory) throw new Error("FFmpeg 固定归档结构无效");
  await mkdir(join(content, "ffmpeg"), { recursive: true });
  for (const name of ["ffmpeg.exe", "ffprobe.exe"])
    await copyFile(join(ffParent, ffDirectory, "bin", name), join(content, "ffmpeg", name));
  for (const name of (await readdir(join(ffParent, ffDirectory))).filter((name) =>
    /license|readme/i.test(name),
  ))
    await cp(join(ffParent, ffDirectory, name), join(content, "ffmpeg", name), { recursive: true });
  await extractFixedArchive(
    required("video2code-web-deps").path,
    join(content, "web-dependencies"),
  );

  // 私有运行环境允许解开大型原生文件；外层插件仍维持既有单文件上限，绝不扩大安装器限制。
  const files = await recordsFor(content);
  const payload = join(out, "work/video-runtime.tar.xz");
  const fileManifest = join(out, "work/video-runtime-files.json");
  const previous = JSON.parse(
    await readFile(join(root, "runtime-manifest.json"), "utf8").catch((error) => {
      if (error.code === "ENOENT") return "null";
      throw error;
    }),
  );
  let cachedPayload;
  if (
    previous?.payloadFormat === "tar.xz" &&
    JSON.stringify(previous.files) === JSON.stringify(files)
  ) {
    const cached = await readFile(payload).catch((error) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (cached?.length === previous.payloadBytes && sha256(cached) === previous.payloadSha256)
      cachedPayload = cached;
  }
  await writeFile(fileManifest, JSON.stringify(files));
  if (!cachedPayload)
    await new Promise((done, reject) => {
      const child = spawn(
        join(root, "runtime/python/python.exe"),
        [join(sourceRoot, "video/pack-runtime.py"), content, payload, fileManifest],
        {
          stdio: "inherit",
          windowsHide: true,
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
        },
      );
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0 ? done() : reject(new Error(`离线运行环境压缩失败：${code}`)),
      );
    });
  const bytes = cachedPayload ?? (await readFile(payload));
  const chunks = [];
  await mkdir(join(root, "runtime/payload"), { recursive: true });
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    const part = bytes.subarray(offset, offset + CHUNK_BYTES);
    const file = `runtime/payload/payload-${String(chunks.length).padStart(3, "0")}.part`;
    await writeFile(join(root, file), part);
    chunks.push({ file, bytes: part.length, sha256: sha256(part) });
  }
  // 同一 latest 目录会重复构建；只移除本脚本上一轮生成且本轮已不再引用的分片，避免旧大包混入新 ZIP。
  const currentChunks = new Set(chunks.map((entry) => entry.file.split("/").at(-1)));
  for (const name of await readdir(join(root, "runtime/payload"))) {
    if (/^payload-\d{3}\.part$/.test(name) && !currentChunks.has(name))
      await unlink(join(root, "runtime/payload", name));
  }
  const seed = await recordsFor(root, join(root, "runtime/python"));
  const manifest = {
    schemaVersion: 1,
    payloadFormat: "tar.xz",
    platform: "win32-x64",
    payloadSha256: sha256(bytes),
    payloadBytes: bytes.length,
    expandedBytes: files.reduce((n, f) => n + f.bytes, 0),
    chunks,
    seed,
    files,
  };
  await writeFile(join(root, "runtime-manifest.json"), JSON.stringify(manifest) + "\n");
  await adaptVideoSource(root, original, wheelManifest);
  const target = join(out, "packages/video2code.zip");
  await zipDirectory(root, target);
  const archive = await readFile(target);
  if (archive.length > 200 * 1024 * 1024)
    throw new Error("视频完整包超过客户端既有的 200 MiB 下载上限，不能发布。");
  const result = {
    name: "video2code",
    version: VERSION,
    platform: "win32-x64",
    path: target,
    bytes: archive.length,
    sha256: sha256(archive),
    expandedRuntimeBytes: manifest.expandedBytes,
  };
  await writeFile(join(out, "video-plugin.json"), JSON.stringify(result, null, 2) + "\n");
  return result;
}

/** 记录实际打包文件；包含长度与原始 SHA-256，供终端首次初始化和后续启动核对。 */
async function recordsFor(root, directory = root) {
  const result = [];
  for (const path of await directoryFiles(directory)) {
    const bytes = await readFile(path);
    result.push({
      file: relative(root, path).replaceAll("\\", "/"),
      bytes: bytes.length,
      sha256: sha256(bytes),
    });
  }
  return result;
}

/** 所有自动入口使用同一个离线启动器，禁用上游后台预热及联网修复，保留实际视频工具。 */
async function adaptVideoSource(root, original, wheelManifest) {
  await mkdir(join(root, "scripts"), { recursive: true });
  for (const name of ["launcher.mjs", "bootstrap.py", "offline-webapp.mjs", "legacy-webapp.py"])
    await copyFile(join(sourceRoot, "video", name), join(root, "scripts", name));
  const plugin = JSON.parse(await readFile(join(root, ".zcode-plugin/plugin.json"), "utf8"));
  plugin.version = VERSION;
  plugin.description = "离线视频与内网页面复刻，包含 Windows x64 完整视频和网页构建环境。";
  plugin.description_i18n = {
    "zh-CN": plugin.description,
    en: "Offline video and intranet website replication with bundled Windows x64 runtimes.",
  };
  plugin.category = "productivity";
  for (const [name, server] of Object.entries(plugin.mcpServers)) {
    // 固定的 Python MCP 1.9.0 使用旧协议，直接标准初始化，避免为版本探测重复展开完整环境。
    server.protocolVersion = "legacy";
    server.command = "${TCODE_PLUGIN_ROOT}/runtime/python/python.exe";
    server.args = [
      "-X",
      "utf8",
      "-B",
      "${TCODE_PLUGIN_ROOT}/scripts/bootstrap.py",
      "${TCODE_PLUGIN_ROOT}",
      "${TCODE_PLUGIN_DATA}",
      name,
    ];
    server.cwd = "${TCODE_PROJECT_DIR}";
    server.env = {
      ...server.env,
      TCODE_PLUGIN_DATA: "${TCODE_PLUGIN_DATA}",
      TCODE_PROJECT_DIR: "${TCODE_PROJECT_DIR}",
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8",
      PYTHONDONTWRITEBYTECODE: "1",
    };
  }
  await mkdir(join(root, ".tcode-plugin"), { recursive: true });
  await writeFile(join(root, ".tcode-plugin/plugin.json"), JSON.stringify(plugin, null, 2) + "\n");
  // 同时改写 .mcp.json，避免客户端合并两份定义时重新得到系统 Python 入口。
  await writeFile(
    join(root, ".mcp.json"),
    JSON.stringify({ mcpServers: plugin.mcpServers }, null, 2) + "\n",
  );
  const hookAdaptations = await adaptVideoHooks(root, sourceRoot);
  let deploy = await readFile(join(root, "mcp/v2c_tools/deploy.py"), "utf8");
  if (
    !deploy.includes('["python3", "-m", "http.server"') ||
    !deploy.includes('["npm", "run", "build"]')
  )
    throw new Error("视频部署实现已变化，请重新核对离线适配");
  deploy = deploy
    .replace("import sys\n", "")
    .replace("import os\n", "import os\nimport sys\n")
    .replace('["python3", "-m", "http.server"', '[sys.executable, "-m", "http.server"')
    .replace(
      '["npm", "run", "build"]',
      '[os.environ["V2C_NODE_BIN"], os.environ["V2C_NPM_CLI"], "run", "build"]',
    );
  const spawnStart = deploy.indexOf("def _spawn_httpd(");
  const spawnEnd = deploy.indexOf("\n\ndef _swap_dir_contents(", spawnStart);
  if (spawnStart < 0 || spawnEnd < 0) throw new Error("视频静态服务入口已变化，请重新核对离线适配");
  deploy =
    deploy.slice(0, spawnStart) +
    "def _spawn_httpd(dst: Path, port: int) -> subprocess.Popen:\n" +
    '    """静态服务不继承 MCP 输入；确认本机监听就绪后才返回。"""\n' +
    "    from .offline_httpd import start_httpd\n    return start_httpd(dst, port)\n" +
    deploy.slice(spawnEnd);
  await copyFile(join(sourceRoot, "video/httpd.py"), join(root, "mcp/v2c_tools/offline_httpd.py"));
  await writeFile(join(root, "mcp/v2c_tools/deploy.py"), deploy);
  // 原版路径接口在 Windows 中文目录可能写到错误文件名；三个工具模块只替换文件 I/O，保留图像算法。
  await copyFile(
    join(sourceRoot, "video/opencv-io.py"),
    join(root, "mcp/v2c_tools/offline_cv_io.py"),
  );
  for (const name of ["video.py", "asset.py", "stillview.py"]) {
    const file = join(root, "mcp/v2c_tools", name);
    const originalSource = await readFile(file, "utf8");
    const adapted = originalSource
      .replace(
        "from __future__ import annotations\n",
        "from __future__ import annotations\nfrom .offline_cv_io import read_image, write_image\n",
      )
      .replaceAll("cv2.imwrite(", "write_image(")
      .replaceAll("cv2.imread(", "read_image(");
    if (adapted === originalSource) throw new Error(`图像工具实现已变化，请重新核对：${name}`);
    await writeFile(file, adapted);
  }
  const doctor =
    '# 环境检查只复用离线启动器，不执行 pip/npm 安装或公网探测。\nimport subprocess, sys\nfrom pathlib import Path\nraise SystemExit(subprocess.call([sys.executable, "-X", "utf8", "-B", str(Path(__file__).resolve().parents[3] / "scripts/legacy-webapp.py"), "env-check"]))\n';
  await writeFile(join(root, "skills/env-setup/scripts/env_doctor.py"), doctor);
  for (const [name, mode] of [
    ["init-webapp.sh", "init-webapp"],
    ["relink-node-modules.sh", "relink"],
  ])
    await writeFile(
      join(root, "skills/web-replicate/scripts", name),
      `#!/usr/bin/env bash\n# 所有网页依赖由离线启动器拥有，不执行包管理器安装或 Git 操作。\nexec "$(dirname "$0")/../../../runtime/python/python.exe" -X utf8 -B "$(dirname "$0")/../../../scripts/legacy-webapp.py" ${mode} "$@"\n`,
    );
  const note =
    "\n> TCode 离线版仅支持 Windows x64。会话开始时会给出实际启动器及数据目录；所有 Python、FFmpeg、网页初始化和构建均使用该启动器的 python、ffmpeg、ffprobe、init-webapp、build 子命令。环境检查使用 env-check，禁止执行 pip/npm 安装、registry 探测或在线依赖预热。参考网站与素材必须来自内网，依赖缺失应由管理员更新完整离线包。\n\n";
  for (const path of (await directoryFiles(root)).filter(
    (p) => p.endsWith("SKILL.md") || /[\\/]commands[\\/][^\\/]+\.md$/.test(p),
  )) {
    const text = await readFile(path, "utf8");
    const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
    const offset = end < 0 ? 0 : end + 4;
    await writeFile(path, text.slice(0, offset) + "\n" + note + text.slice(offset));
  }
  const fullstackPath = join(root, "skills/video2fullstack/SKILL.md");
  const fullstack = (await readFile(fullstackPath, "utf8"))
    .replaceAll(
      "npm install express better-sqlite3",
      "使用随包 Express 与 Node 内置 node:sqlite，无需安装",
    )
    .replaceAll(
      "open better-sqlite3 at `server/data/app.db`",
      "使用 `import { DatabaseSync } from 'node:sqlite'`，创建 `new DatabaseSync('server/data/app.db')`",
    )
    .replaceAll(
      "**better-sqlite3**; fallback: a JSON file store you flush on write | if better-sqlite3 fails to build in this container, do NOT burn rounds — fall back immediately.",
      "**Node 内置 node:sqlite 的 DatabaseSync**；无需额外原生扩展 | 先建立 server/data 目录再打开数据库。",
    )
    .replaceAll(
      "npm install && npm run build && npm start",
      "通过离线启动器 build 构建，随后用离线启动器 node server/index.mjs 启动服务",
    )
    .replaceAll(
      "npm run build && npm run seed && npm start",
      "离线启动器 build、node server/seed.mjs、node server/index.mjs",
    )
    .replaceAll(
      "`cd app && npm run build` — must pass (no `npm create`/`npm install` needed unless you added a package).",
      "在项目目录执行离线启动器 build；新增依赖由管理员更新完整离线包，不执行 npm install。",
    )
    .replaceAll("`node server/index.mjs`", "`离线启动器 node server/index.mjs`")
    .replaceAll("`node server/seed.mjs`", "`离线启动器 node server/seed.mjs`");
  await writeFile(fullstackPath, fullstack);
  await copyFile(join(sourceRoot, "video/env-setup.md"), join(root, "skills/env-setup/SKILL.md"));
  await writeFile(
    join(root, "hooks/env_check.py"),
    '# 原后台依赖预热已由完整离线包替代，该兼容入口不进行安装或联网。\nprint("请使用会话提供的离线 env-check 命令。")\n',
  );
  await mkdir(join(root, "source"), { recursive: true });
  await writeFile(join(root, "source/python-wheels.json"), JSON.stringify(wheelManifest, null, 2));
  await writeFile(
    join(root, "source/tcode-offline.json"),
    JSON.stringify(
      {
        source: "ZCode",
        originalVersion: original.version,
        originalSha256: original.sha256,
        originalUrl: original.source,
        version: VERSION,
        hookAdaptations,
        adaptations: [
          "固定 Windows x64 完整依赖",
          "全部入口复用随包启动器",
          "关闭自动安装、后台预热和公网连接",
          "部署使用随包解释器和 Node",
          "Windows 静态服务隔离协议输入、无窗口启动，实际监听就绪后才返回网址",
          "模板初始化不更改 Git",
          "主线程加载媒体原生模块，工具复用字节编解码以支持中文路径",
          "网页模板保留锁定依赖，全栈示例使用随包 Express 与 Node SQLite",
          "内网代理和重定向不能转发到公网素材",
        ],
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(
    JSON.stringify(await packageOfflineVideoPlugin({ output: process.argv[2] }), null, 2),
  );
