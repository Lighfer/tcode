import { dirname, join, resolve } from "node:path";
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

async function main() {
  const { values } = parseArgs({
    options: {
      platform: { type: "string" },
      "skip-bundle": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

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

  const id = Date.now().toString(36);
  const image = `tcode-hub-smoke:${id}`;
  const container = `tcode-hub-smoke-${id}`;
  const volume = `tcode-hub-smoke-${id}`;
  try {
    runDocker(
      runner,
      buildxLoadArgs({ platform, tag: image, contextDir: runner.toDockerPath(HUB_ROOT) }),
    );
    runDocker(runner, ["volume", "create", volume]);
    runDocker(runner, [
      "run",
      "-d",
      "--name",
      container,
      "-e",
      `HUB_ADMIN_TOKEN=${SMOKE_ADMIN_TOKEN}`,
      "-v",
      `${volume}:/data`,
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
    removeQuietly(runner, ["volume", "rm", volume]);
    removeQuietly(runner, ["rmi", image]);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
