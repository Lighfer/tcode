import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createRequire } from "node:module";
import { prepareOriginalRuntime } from "./prepare-original-runtime.mjs";
import { adaptWindowsHelper } from "./adapt-windows-helper.mjs";
import { adaptComputerUseSdk } from "./adapt-computer-use-sdk.mjs";
import { adaptComputerUseDocument } from "./adapt-computer-use-docs.mjs";
import { buildWindowsAutomationBridge } from "./build-windows-bridge.mjs";
import { fileURLToPath } from "node:url";
import { extractComputerUseSource } from "./source-archive.mjs";
import { resolveComputerUseArchive } from "../source-assets.mjs";

const require = createRequire(new URL("../../packages/services/package.json", import.meta.url));
const { ZipFile } = require("yazl");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** 已发布或已固定为分发基线的版本；同版本字节不可重建覆盖，新修复必须使用新版本号。 */
const PROTECTED_VERSIONS = ["0.6.4", "0.6.5", "0.6.6", "0.6.7", "0.6.8"];

/**
 * 从固定的原版输入构建插件 ZIP。`version` 必须显式提供：已固定的版本都受保护，没有可安全使用的默认版本。
 * 版本校验先于任何文件写入，被拒绝时不会创建输出目录。
 */
export async function packageComputerUsePlugin({ source, output, version }) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? ""))
    throw new Error(
      `插件版本必须为三段式版本号（当前值：${version ?? "未提供"}），请用 --version 指定尚未固定的新版本号`,
    );
  if (PROTECTED_VERSIONS.includes(version))
    throw new Error(
      `${version} 已发布或已固定为分发基线，不能重建替换原包；受保护版本：${PROTECTED_VERSIONS.join("、")}，请使用新的版本号`,
    );
  const out = resolve(output);
  if (existsSync(join(out, `computer-use-${version}-win32-x64.zip`)))
    throw new Error("目标插件 ZIP 已存在，请使用新的隔离输出目录，不覆盖既有产物");
  const { source: upstreamSource } = await resolveComputerUseArchive("upstream");
  await mkdir(out, { recursive: true });
  // 换机后没有仓库外的提取目录；默认从 Git 固定输入还原，显式来源保留原有布局。
  const sourceRoot =
    source ?? (await extractComputerUseSource(await mkdtemp(join(out, ".inputs-"))));
  const extracted = resolve(sourceRoot, "computer-use-extracted");
  const root = join(out, `computer-use-${version}`);
  if (existsSync(root)) throw new Error("目标插件目录已存在，拒绝混入旧构建文件");
  await mkdir(root, { recursive: true });
  const records = [];
  for (const [from, to] of [
    ["packages/zcode-cua-plugin/docs", "docs"],
    ["packages/zcode-cua-plugin/skills", "skills"],
    ["packages/node-repl-host/node_modules", "runtime/node_modules"],
    ["tools/cua-helper", "runtime/helper"],
  ]) {
    await cp(join(extracted, from), join(root, to), { recursive: true, dereference: false });
    for (const path of await files(join(extracted, from)))
      records.push({
        file: `${to}/${relative(join(extracted, from), path).replaceAll("\\", "/")}`,
        source: relative(extracted, path).replaceAll("\\", "/"),
        sourceSha256: sha256(await readFile(path)),
      });
  }
  await mkdir(join(root, "scripts"), { recursive: true });
  if (
    sha256(await readFile(join(root, "runtime/helper/build/Release/ax_native.node"))) !==
    "11f8bc9c053636fd7199a1e5802a82df652db6bf5ae232165bc530da7530b534"
  )
    throw new Error("原版 Windows x64 原生模块来源哈希不符");
  const sdkSource = await readFile(
    join(extracted, "packages/zcode-cua-plugin/scripts/computer-use-client.mjs"),
    "utf8",
  );
  // 来源哈希与全部锚点由适配模块核对；任一不符直接抛错，不产出半适配的包。
  const adaptedSdk = adaptComputerUseSdk(sdkSource);
  await writeFile(join(root, "scripts/computer-use-client.mjs"), adaptedSdk.source);
  records.push({
    file: "scripts/computer-use-client.mjs",
    source: "packages/zcode-cua-plugin/scripts/computer-use-client.mjs",
    sourceSha256: adaptedSdk.sourceSha256,
    adaptations: adaptedSdk.adaptations,
  });
  await prepareOriginalRuntime(
    join(extracted, "packages/node-repl-host/dist/mcp/server.js"),
    join(root, "runtime/computer-use.mjs").replaceAll("\\", "/"),
  );
  const helperPath = join(root, "runtime/helper/dist/windows-helper.js");
  const adaptedHelper = adaptWindowsHelper(await readFile(helperPath, "utf8"));
  await writeFile(helperPath, adaptedHelper.source);
  const helperRecord = records.find(
    (record) => record.file === "runtime/helper/dist/windows-helper.js",
  );
  helperRecord.adaptations = adaptedHelper.adaptations;
  const bridgeDirectory = join(root, "runtime/helper/dist/tcode");
  await mkdir(bridgeDirectory, { recursive: true });
  await mkdir(join(root, "source/tcode"), { recursive: true });
  await cp(
    fileURLToPath(new URL("../../LICENSE", import.meta.url)),
    join(root, "source/tcode/LICENSE"),
  );
  for (const name of [
    "windows-live-elements.cjs",
    "windows-automation-bridge.cjs",
    "native/WindowsAutomationBridge.cs",
  ]) {
    const bytes = await readFile(fileURLToPath(new URL(name, import.meta.url)));
    const target = name.endsWith(".cs")
      ? "source/tcode/WindowsAutomationBridge.cs"
      : `runtime/helper/dist/tcode/${name}`;
    await writeFile(join(root, target), bytes);
    records.push({
      file: target,
      source: `scripts/computer-use/${name}`,
      sourceSha256: sha256(bytes),
      adaptations: ["项目所有者批准的 Windows 修复适配源码"],
    });
  }
  const ghostSessionSource = fileURLToPath(
    new URL("../../packages/tcode-cua/windows-ghost-session.cjs", import.meta.url),
  );
  const ghostSessionBytes = await readFile(ghostSessionSource);
  await writeFile(join(bridgeDirectory, "windows-ghost-session.cjs"), ghostSessionBytes);
  records.push({
    file: "runtime/helper/dist/tcode/windows-ghost-session.cjs",
    source: "packages/tcode-cua/windows-ghost-session.cjs",
    sourceSha256: sha256(ghostSessionBytes),
    adaptations: ["继承父子IPC严格生命周期契约；现有协调器唯一状态所有者"],
  });
  const bridgeBuild = await buildWindowsAutomationBridge(
    join(bridgeDirectory, "windows-uia-bridge.exe"),
  );
  records.push({
    file: "runtime/helper/dist/tcode/windows-uia-bridge.exe",
    source: bridgeBuild.source,
    sourceSha256: bridgeBuild.sourceSha256,
    build: bridgeBuild,
  });
  // 文档只改品牌、环境变量和资源路径，不修改 SDK/API 语义；Windows 使用约束与引导语句见适配模块。
  for (const directory of ["docs", "skills"])
    for (const path of await files(join(root, directory))) {
      if (!/\.(md|json)$/.test(path)) continue;
      const content = await readFile(path, "utf8");
      const relativePath = relative(root, path).replaceAll("\\", "/");
      const branded = content
        .replaceAll("ZCODE_", "TCODE_")
        .replaceAll("zcode-cua-plugin", "computer-use")
        .replaceAll("ZCode", "TCode");
      const adaptedContent = adaptComputerUseDocument(relativePath, branded);
      await writeFile(path, adaptedContent);
      if (adaptedContent !== branded) {
        const record = records.find((item) => item.file === relativePath);
        if (record)
          record.adaptations = [
            "品牌与环境变量名替换",
            "引导语句只信任电脑控制插件根，缺失时说明原因与处理方式",
            "同步 ZCode 4.2.0 观察输出及返回类型，补充 Windows 使用约束说明",
          ];
      }
    }
  await mkdir(join(root, ".tcode-plugin"), { recursive: true });
  await mkdir(join(root, "source"), { recursive: true });
  await cp(
    join(extracted, "packages/zcode-cua-plugin/.zcode-plugin/plugin.json"),
    join(root, "source/original-plugin.json"),
  );
  const manifest = {
    name: "computer-use",
    version,
    description:
      "电脑控制：操作 Windows 应用、鼠标、键盘和界面元素，截图与对应的窗口信息一起返回。",
    author: { name: "ZCode" },
    license: "MIT AND Apache-2.0",
    skills: "skills",
  };
  await writeFile(
    join(root, ".tcode-plugin/plugin.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify(
      { name: "@tcode/computer-use-plugin", version, type: "module", private: true },
      null,
      2,
    ) + "\n",
  );
  await writeFile(
    join(root, "SOURCE-NOTICE.md"),
    `# 来源与适配\n\n组件来自项目所有者提供的 ZCode ${upstreamSource.version} Windows x64 安装包（官方来源和签名见 provenance.json）。原版插件和 Computer Use 组件版本为 ${upstreamSource.componentVersion}；TCode 分发插件版本为 ${version}。原版插件清单声明 MIT，依赖自身的许可文件随包保留。完整来源清单、原文件和适配文件哈希见 provenance.json。\n\nWindows helper 沿用原版命名管道和控制协议；ax_native.node 未修改。项目所有者批准的修复为：按当前窗口树校验过期元素；使用 Windows UI Automation / EM_SETSEL 正确设置文本选区，且后台窗口的选择不再把窗口置前；粘贴等待剪贴板读取确认再恢复原内容。随包 windows-uia-bridge.exe 的 C# 源码、编译器版本及哈希单独记录；使用 Windows 自带 .NET Framework 4.x 和 UI Automation，不下载依赖。新增源码按本仓库 LICENSE 分发。\n\nWindows 多会话光标收尾额外复用既有会话协调器：仅当前父进程继承IPC接受原生命周期事件，保会话ID、事件ID、序号与真实取消原因。物理runtime-retired只隐藏可恢复逻辑组，永久session-closed才移除；新实例绑定不改原生组。真实Runtime实例身份经原请求命名空间和主线程账本进入原scope，capture及原生派发只在同一会话记录保存当次归属；迟到旧终态不能隐藏新实例动作，复用旧截图引用的move同样记录。三处库上下文白名单适配单独记录哈希。SDK 的观察投影来自 ZCode 4.2.0（zai-org/ZCode 提交 82a618d43999f50b22115cfba5d602ec2c6b9e8b），由 TCode 0.0.23 起的共享宿主配对可见截图与元数据。其他 SDK 适配包括桥接 Symbol 改名；失败按提示文案归类为文档约定的错误码；FOREGROUND_REQUIRED 列入禁止重试集合；识别 Windows 的“应用无法解析”文案；本地参数校验失败改用新增的 INVALID_ARGUMENT；按文字选择只用最近一次观察的元素文本，文本输入类动作之后须先重新观察，否则以 STALE_STATE 拒绝。helper 另外拒绝绑定 TCode 自己的窗口，并把显示名与 Windows 提示文案中的产品名改为 TCode；鼠标指示覆盖层窗口标题由原生模块绘制，仍为上游名称。文档的引导语句只信任电脑控制插件根，并补充 Windows 使用约束。逐项适配与哈希见 provenance.json。不通过公开命名管道新增控制入口，不启用macOS PiP。原版 Windows 连接鉴权缺口按项目所有者决定保留，不能作为鉴权校验通过。macOS PiP 不在本包 Windows 功能承诺内。安装后默认关闭；启用和执行过程不下载运行依赖。\n`,
  );
  const integrity = {};
  for (const path of await files(root)) {
    const name = relative(root, path).replaceAll("\\", "/");
    if (name === "computer-use-runtime.json" || name === "provenance.json") continue;
    integrity[name] = sha256(await readFile(path));
  }
  const runtimeManifest = {
    schemaVersion: 1,
    pluginId: "computer-use@tcode-hub",
    pluginVersion: version,
    // 0.0.23 的共享宿主会关联最后一张可见截图与同次元数据，旧宿主不能正确合并多帧。
    minimumClientVersion: "0.0.23",
    platform: "win32",
    arch: "x64",
    electronVersion: upstreamSource.electronVersion,
    runtimeEntry: "runtime/computer-use.mjs",
    sdkEntry: "scripts/computer-use-client.mjs",
    helperEntry: "runtime/helper/dist/windows-helper.js",
    nativeAddon: "runtime/helper/build/Release/ax_native.node",
    source: upstreamSource,
    files: integrity,
  };
  await writeFile(
    join(root, "computer-use-runtime.json"),
    JSON.stringify(runtimeManifest, null, 2) + "\n",
  );
  await writeFile(
    join(root, "provenance.json"),
    JSON.stringify({ source: runtimeManifest.source, records, files: integrity }, null, 2) + "\n",
  );
  const archive = join(out, `computer-use-${version}-win32-x64.zip`);
  const zip = new ZipFile();
  const stream = createWriteStream(archive);
  const done = new Promise((res, rej) => {
    stream.on("close", res);
    stream.on("error", rej);
    zip.outputStream.on("error", rej);
  });
  zip.outputStream.pipe(stream);
  for (const path of await files(root))
    zip.addFile(path, relative(root, path).replaceAll("\\", "/"));
  zip.end();
  await done;
  const archiveHash = sha256(await readFile(archive));
  await writeFile(`${archive}.sha256`, `${archiveHash}  ${archive.split(/[\\/]/).pop()}\n`);
  return { root, archive, sha256: archiveHash, fileCount: Object.keys(integrity).length + 2 };
}

async function files(root) {
  const entries = await readdir(root, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`插件包不允许符号链接：${entry.name}`);
    if (entry.isDirectory()) result.push(...(await files(path)));
    else if (entry.isFile()) result.push(path);
  }
  return result.sort();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values } = parseArgs({
    options: {
      source: { type: "string" },
      version: { type: "string" },
      out: { type: "string", default: ".agent-runtime/artifacts/computer-use" },
    },
  });
  console.log(
    JSON.stringify(
      await packageComputerUsePlugin({
        source: values.source,
        output: values.out,
        version: values.version,
      }),
      null,
      2,
    ),
  );
}
