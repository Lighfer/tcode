import { spawnSync } from "node:child_process";
import { runCommand, runCommandAndReadStdout } from "../../../../scripts/spawn-command.mjs";

const SERVER_VERSION_ARGS = ["version", "--format", "{{.Server.Version}}"];

function canRunCommand(command, args) {
  const result = spawnSync(command, args, { stdio: "ignore", windowsHide: true, timeout: 30_000 });
  return !result.error && result.status === 0;
}

function wslPathOf(hostPath) {
  return runCommandAndReadStdout("wsl.exe", ["-e", "wslpath", "-a", hostPath]).trim();
}

/**
 * 选择 docker 的执行方式：原生 docker 优先；Windows 上没有原生 docker 时使用 WSL 中的 docker，
 * 此时传给 docker 的宿主机路径需要转换成 WSL 路径。两者都不可用直接报错，不静默降级。
 */
export function resolveDockerRunner({
  platform = process.platform,
  canRun = canRunCommand,
  wslPath = wslPathOf,
} = {}) {
  if (canRun("docker", SERVER_VERSION_ARGS)) {
    return {
      kind: "native",
      command: "docker",
      baseArgs: [],
      toDockerPath: (hostPath) => hostPath,
    };
  }
  if (platform === "win32" && canRun("wsl.exe", ["-e", "docker", ...SERVER_VERSION_ARGS])) {
    return { kind: "wsl", command: "wsl.exe", baseArgs: ["-e", "docker"], toDockerPath: wslPath };
  }
  throw new Error(
    platform === "win32"
      ? "未找到可用的 Docker：原生 docker 与 WSL 中的 docker 都无法连接守护进程。请安装 Docker Desktop，或在 WSL 中安装并启动 Docker Engine。"
      : "未找到可用的 Docker：docker version 无法连接守护进程，请确认已安装并启动 Docker Engine。",
  );
}

export const runDocker = (runner, args, options) =>
  runCommand(runner.command, [...runner.baseArgs, ...args], options);

export const readDocker = (runner, args, options) =>
  runCommandAndReadStdout(runner.command, [...runner.baseArgs, ...args], options);

const BUILDX_COMMON_ARGS = ["--provenance=false", "--sbom=false"];

/**
 * 导出镜像归档：`--output` 按 CSV 解析，路径里的逗号或引号会被截断成错误的目标，因此直接拒绝；
 * 多个标签必须用多个 `-t`，`--output` 里重复的 `name=` 只有最后一个生效。
 */
export function buildxBuildArgs({ platform, tags, imageTarPath, contextDir }) {
  if (/[,"]/u.test(imageTarPath)) {
    throw new Error(`镜像归档路径不能包含逗号或引号（--output 按 CSV 解析）: ${imageTarPath}`);
  }
  return [
    "buildx",
    "build",
    "--platform",
    platform,
    ...BUILDX_COMMON_ARGS,
    ...tags.flatMap((tag) => ["-t", tag]),
    "--output",
    `type=docker,dest=${imageTarPath}`,
    contextDir,
  ];
}

export function buildxLoadArgs({ platform, tag, contextDir }) {
  return [
    "buildx",
    "build",
    "--platform",
    platform,
    ...BUILDX_COMMON_ARGS,
    "-t",
    tag,
    "--load",
    contextDir,
  ];
}
