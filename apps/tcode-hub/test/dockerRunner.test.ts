import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importRepoModule } from "./repoModules.js";

interface DockerRunner {
  kind: "native" | "wsl";
  command: string;
  baseArgs: string[];
  toDockerPath(hostPath: string): string;
}
interface DockerRunnerModule {
  resolveDockerRunner(deps: {
    platform: string;
    canRun(command: string, args: string[]): boolean;
    wslPath(hostPath: string): string;
  }): DockerRunner;
  buildxBuildArgs(options: {
    platform: string;
    tags: string[];
    imageTarPath: string;
    contextDir: string;
  }): string[];
  buildxLoadArgs(options: { platform: string; tag: string; contextDir: string }): string[];
}

const runnerModule = await importRepoModule<DockerRunnerModule>(
  "apps/tcode-hub/scripts/image-package/dockerRunner.mjs",
);

function resolveWith(platform: string, available: string[]) {
  const probes: Array<[string, string[]]> = [];
  const runner = () =>
    runnerModule.resolveDockerRunner({
      platform,
      canRun: (command, args) => {
        probes.push([command, args]);
        return available.includes(command);
      },
      wslPath: (hostPath) => hostPath.replace(/^([A-Za-z]):/, "/mnt/$1").replaceAll("\\", "/"),
    });
  return { runner, probes };
}

describe("docker 执行方式选择", () => {
  it("原生 docker 可用时直接使用，不探测 WSL", () => {
    const { runner, probes } = resolveWith("win32", ["docker", "wsl.exe"]);
    const resolved = runner();
    assert.equal(resolved.kind, "native");
    assert.equal(resolved.command, "docker");
    assert.deepEqual(resolved.baseArgs, []);
    assert.equal(resolved.toDockerPath("C:\\a\\b"), "C:\\a\\b");
    assert.deepEqual(probes, [["docker", ["version", "--format", "{{.Server.Version}}"]]]);
  });

  it("Windows 上没有原生 docker 时改用 wsl.exe -e docker，并转换路径", () => {
    const { runner, probes } = resolveWith("win32", ["wsl.exe"]);
    const resolved = runner();
    assert.equal(resolved.kind, "wsl");
    assert.equal(resolved.command, "wsl.exe");
    assert.deepEqual(resolved.baseArgs, ["-e", "docker"]);
    assert.equal(resolved.toDockerPath("C:\\Users\\me\\out"), "/mnt/C/Users/me/out");
    assert.deepEqual(probes[1], [
      "wsl.exe",
      ["-e", "docker", "version", "--format", "{{.Server.Version}}"],
    ]);
  });

  it("Linux/macOS 上没有 docker 时直接报错，不尝试 WSL", () => {
    const { runner, probes } = resolveWith("linux", ["wsl.exe"]);
    assert.throws(runner, /未找到可用的 Docker/);
    assert.equal(probes.length, 1);
  });

  it("Windows 上原生与 WSL 都不可用时报错并提示两种安装方式", () => {
    const { runner } = resolveWith("win32", []);
    assert.throws(runner, /未找到可用的 Docker.*WSL/s);
  });
});

describe("buildx 参数", () => {
  const base = {
    platform: "linux/arm64",
    tags: ["tcode-hub:0.0.6", "tcode-hub:latest"],
    imageTarPath: "/out/image.tar",
    contextDir: "/repo/apps/tcode-hub",
  };

  it("导出归档时每个标签各写一个 -t，且关闭 provenance 与 sbom", () => {
    assert.deepEqual(runnerModule.buildxBuildArgs(base), [
      "buildx",
      "build",
      "--platform",
      "linux/arm64",
      "--provenance=false",
      "--sbom=false",
      "-t",
      "tcode-hub:0.0.6",
      "-t",
      "tcode-hub:latest",
      "--output",
      "type=docker,dest=/out/image.tar",
      "/repo/apps/tcode-hub",
    ]);
  });

  it("输出路径含逗号或引号时拒绝：--output 按 CSV 解析，会被截断成错误的目标", () => {
    for (const imageTarPath of ["/out,dir/image.tar", '/out"dir/image.tar']) {
      assert.throws(
        () => runnerModule.buildxBuildArgs({ ...base, imageTarPath }),
        /逗号或引号/,
        imageTarPath,
      );
    }
  });

  it("冒烟用的构建加载到本地镜像库", () => {
    assert.deepEqual(
      runnerModule.buildxLoadArgs({
        platform: "linux/amd64",
        tag: "tcode-hub-smoke:1",
        contextDir: "/repo/apps/tcode-hub",
      }),
      [
        "buildx",
        "build",
        "--platform",
        "linux/amd64",
        "--provenance=false",
        "--sbom=false",
        "-t",
        "tcode-hub-smoke:1",
        "--load",
        "/repo/apps/tcode-hub",
      ],
    );
  });
});
