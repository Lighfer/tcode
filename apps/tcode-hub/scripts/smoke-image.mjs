import { mkdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runCommand } from "../../../scripts/spawn-command.mjs";
import {
  buildxLoadArgs,
  readDocker,
  resolveDockerRunner,
  runDocker,
} from "./image-package/dockerRunner.mjs";
import { platformOfDockerArch, resolvePlatform } from "./image-package/packageFiles.mjs";
import { withImageBuildContext } from "./image-package/buildContext.mjs";

const HUB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(HUB_ROOT, "../..");
const CHECKS_SCRIPT = join(HUB_ROOT, "scripts/image-package/smokeChecks.mjs");
const CHECKS_PATH_IN_CONTAINER = "/tmp/smoke-checks.mjs";
/** Dockerfile 的 HEALTHCHECK 间隔为 30 秒，首次探测在启动后约 30 秒。 */
const HEALTHY_TIMEOUT_MS = 60_000;
/** 仅用于冒烟容器的一次性令牌，让管理台随容器启用以便检查；容器与数据卷随后即被清理。 */
const SMOKE_ADMIN_TOKEN = "smoke-admin-token-0123456789";

const USAGE = `用法: node scripts/smoke-image.mjs [选项]

  --platform <平台>   必须与构建机 docker 的原生架构一致（默认取原生架构）
  --skip-bundle       跳过 pnpm bundle（仅在 dist 刚构建完时使用）
  --data-dir <目录>   测试数据目录，必须位于仓库 .codex-runtime 内；默认 hub-smoke/<时间戳>
  -h, --help          显示本说明`;

async function waitUntilHealthy(runner, container) {
  const deadline = Date.now() + HEALTHY_TIMEOUT_MS;
  let status = "";
  while (Date.now() < deadline) {
    status = readDocker(runner, [
      "inspect",
      "--format",
      "{{.State.Health.Status}}",
      container,
    ]).trim();
    if (status === "healthy") return;
    await sleep(3000);
  }
  throw new Error(`容器在 ${HEALTHY_TIMEOUT_MS / 1000} 秒内没有进入 healthy，当前状态: ${status}`);
}

function removeQuietly(runner, args) {
  try {
    runDocker(runner, args, { stdio: "ignore" });
  } catch (error) {
    console.warn(`清理失败（可手工执行 docker ${args.join(" ")}）: ${error.message}`);
  }
}

async function resolveDataDir(input, id) {
  const runtimeRoot = join(REPO_ROOT, ".codex-runtime");
  const dataDir = resolve(input ?? join(runtimeRoot, "hub-smoke", id));
  const inside = (root, target) => {
    const suffix = relative(root, target);
    return suffix && suffix.split(sep)[0] !== ".." && !isAbsolute(suffix);
  };
  if (!inside(runtimeRoot, dataDir))
    throw new Error("数据目录必须位于仓库 .codex-runtime 内的隔离子目录");
  await mkdir(runtimeRoot, { recursive: true });
  const actualRoot = await realpath(runtimeRoot);
  let existing = dataDir;
  for (;;) {
    try {
      const actual = await realpath(existing);
      const target = resolve(actual, relative(existing, dataDir));
      if (!inside(actualRoot, target))
        throw new Error("数据目录必须位于仓库 .codex-runtime 内，不能经符号链接越界");
      break;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      existing = dirname(existing);
    }
  }
  await mkdir(dataDir, { recursive: true });
  return dataDir;
}

async function main() {
  const { values } = parseArgs({
    options: {
      platform: { type: "string" },
      "skip-bundle": { type: "boolean", default: false },
      "data-dir": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const id = Date.now().toString(36);
  // 测试数据绑定到统一目录，避免命名卷留在 WSL 中而无法一键释放空间。
  const dataDir = await resolveDataDir(values["data-dir"], id);
  const runner = resolveDockerRunner();
  const nativePlatform = platformOfDockerArch(
    readDocker(runner, ["info", "--format", "{{.Architecture}}"]).trim(),
  );
  const { platform } = resolvePlatform(values.platform ?? nativePlatform);
  if (platform !== nativePlatform) {
    throw new Error(
      `构建机 docker 的原生架构是 ${nativePlatform}，无法运行 ${platform} 容器；冒烟只能验证原生架构`,
    );
  }
  if (!values["skip-bundle"]) {
    runCommand("pnpm", ["--dir", "apps/tcode-hub", "bundle"], { cwd: REPO_ROOT });
  }

  const image = `tcode-hub-smoke:${id}`;
  const container = `tcode-hub-smoke-${id}`;
  const network = `tcode-hub-smoke-${id}`;
  let networkCreated = false;
  try {
    await withImageBuildContext(
      {
        outDir: dataDir,
        dockerfile: join(HUB_ROOT, "Dockerfile"),
        distDir: join(HUB_ROOT, "dist"),
      },
      (contextDir) =>
        runDocker(
          runner,
          buildxLoadArgs({ platform, tag: image, contextDir: runner.toDockerPath(contextDir) }),
        ),
    );
    // 默认 docker0 可能由宿主机网络变化而失效；专用内网桥只归本次冒烟所有，不干预现有服务。
    runDocker(runner, ["network", "create", "--internal", network]);
    networkCreated = true;
    runDocker(runner, [
      "run",
      "-d",
      "--name",
      container,
      "--network",
      network,
      "-e",
      `HUB_ADMIN_TOKEN=${SMOKE_ADMIN_TOKEN}`,
      "-v",
      `${runner.toDockerPath(dataDir)}:/data`,
      image,
    ]);
    runDocker(runner, [
      "cp",
      runner.toDockerPath(CHECKS_SCRIPT),
      `${container}:${CHECKS_PATH_IN_CONTAINER}`,
    ]);
    runDocker(runner, ["exec", container, "node", CHECKS_PATH_IN_CONTAINER, "before"]);
    await waitUntilHealthy(runner, container);
    console.log("HEALTHCHECK 已进入 healthy，重启容器验证持久化");
    runDocker(runner, ["restart", container]);
    runDocker(runner, ["exec", container, "node", CHECKS_PATH_IN_CONTAINER, "after"]);
    console.log(`冒烟全部通过（${platform}，镜像 ${image}）`);
  } finally {
    removeQuietly(runner, ["rm", "-f", container]);
    if (networkCreated) removeQuietly(runner, ["network", "rm", network]);
    removeQuietly(runner, ["rmi", image]);
    console.log(`测试数据保留在 ${dataDir}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
