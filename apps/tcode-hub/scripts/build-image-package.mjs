import { stageSkillBundles } from "./stage-skill-bundles.mjs";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runCommand } from "../../../scripts/spawn-command.mjs";
import { buildxBuildArgs, resolveDockerRunner, runDocker } from "./image-package/dockerRunner.mjs";
import {
  DEFAULT_PLATFORM,
  formatSha256Sums,
  imageTags,
  normalizeLineEndings,
  packageName,
  renderLoadScript,
  renderReadme,
  resolvePlatform,
} from "./image-package/packageFiles.mjs";
import { verifyImageTar } from "./image-package/verifyImageTar.mjs";

const HUB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(HUB_ROOT, "../..");
const DIST_DIR = join(HUB_ROOT, "dist");
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/u;

const USAGE = `用法: node scripts/build-image-package.mjs [选项]

  --platform <平台>   目标平台，linux/arm64（默认）或 linux/amd64
  --out <目录>        输出目录，默认 dist/release
  --skip-bundle       跳过 pnpm bundle（仅在 dist 刚构建完时使用）
  -h, --help          显示本说明`;

function sha256OfFile(path) {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolveHash(hash.digest("hex")));
  });
}

async function readVersion() {
  const { version } = JSON.parse(await readFile(join(REPO_ROOT, "package.json"), "utf8"));
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`根 package.json 的 version 不能用作镜像标签: ${version}`);
  }
  return version;
}

async function writeStageFiles(stageDir, { version, platform }) {
  const composeText = normalizeLineEndings(await readFile(join(HUB_ROOT, "compose.yaml"), "utf8"));
  await Promise.all([
    writeFile(join(stageDir, "compose.yaml"), composeText),
    writeFile(join(stageDir, "load-image.sh"), renderLoadScript()),
    writeFile(join(stageDir, "README.txt"), renderReadme({ version, platform })),
  ]);
  const names = ["image.tar", "compose.yaml", "load-image.sh", "README.txt"];
  const hashes = await Promise.all(names.map((name) => sha256OfFile(join(stageDir, name))));
  await writeFile(
    join(stageDir, "SHA256SUMS"),
    formatSha256Sums(names.map((name, index) => ({ name, sha256: hashes[index] }))),
  );
}

async function main() {
  const { values } = parseArgs({
    options: {
      platform: { type: "string", default: DEFAULT_PLATFORM },
      out: { type: "string", default: join(DIST_DIR, "release") },
      "skip-bundle": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const target = resolvePlatform(values.platform);
  const version = await readVersion();
  const name = packageName(version, target.platform);
  const tags = imageTags(version);
  const outDir = resolve(values.out);
  const stageDir = join(outDir, name);
  const archiveName = `${name}.tar.gz`;

  if (!values["skip-bundle"]) {
    runCommand("pnpm", ["--dir", "apps/tcode-hub", "bundle"], { cwd: REPO_ROOT });
  }

  await stageSkillBundles(join(DIST_DIR, "skills"));

  const runner = resolveDockerRunner();
  console.log(
    `使用 ${runner.kind === "wsl" ? "WSL 中的 docker" : "本机 docker"} 构建 ${target.platform} 镜像`,
  );
  await rm(stageDir, { recursive: true, force: true });
  await mkdir(stageDir, { recursive: true });
  const imageTarPath = join(stageDir, "image.tar");
  // WSL 的 Docker 无法可靠解引用 Windows 开发目录链接；只展开实际分发文件作为上下文。
  const contextDir = await mkdtemp(join(outDir, ".image-context-"));
  try {
    await mkdir(join(contextDir, "dist"));
    await cp(join(HUB_ROOT, "Dockerfile"), join(contextDir, "Dockerfile"));
    for (const resource of ["hub.mjs", "web", "admin", "skills"]) {
      await cp(join(DIST_DIR, resource), join(contextDir, "dist", resource), {
        recursive: true,
        dereference: true,
      });
    }
    runDocker(
      runner,
      buildxBuildArgs({
        platform: target.platform,
        tags,
        imageTarPath: runner.toDockerPath(imageTarPath),
        contextDir: runner.toDockerPath(contextDir),
      }),
    );
  } finally {
    await rm(contextDir, { recursive: true, force: true });
  }

  const report = await verifyImageTar({
    imageTarPath,
    platform: target.platform,
    tags,
    distDir: DIST_DIR,
  });
  if (!report.ok) {
    throw new Error(`镜像静态自检未通过，未生成压缩包:\n  - ${report.problems.join("\n  - ")}`);
  }
  console.log(
    `静态自检通过: 架构 ${report.summary.architecture}，node ELF e_machine ${report.summary.nodeElfMachine}，` +
      `${report.summary.layerCount} 层，应用文件 ${report.summary.appFileCount} 个与 dist 逐文件一致`,
  );

  await writeStageFiles(stageDir, { version, platform: target.platform });
  runCommand("tar", ["-czf", archiveName, name], { cwd: outDir });
  const archivePath = join(outDir, archiveName);
  const archiveSha256 = await sha256OfFile(archivePath);
  await writeFile(`${archivePath}.sha256`, `${archiveSha256}  ${archiveName}\n`);
  await rm(stageDir, { recursive: true, force: true });

  const { size } = await stat(archivePath);
  console.log(`镜像包已生成: ${archivePath}`);
  console.log(`  大小 ${(size / 1024 / 1024).toFixed(1)} MB，SHA-256 ${archiveSha256}`);
  console.log(
    "  本脚本只做静态自检；运行时冒烟见 pnpm --dir apps/tcode-hub smoke:image（hub.spec.md「验证口径」）",
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
